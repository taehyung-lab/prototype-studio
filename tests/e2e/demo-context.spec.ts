import { expect, test } from '@playwright/test';
import { demoHtml } from '../../src/features/demos/model/demo-html';
import type { Demo } from '../../src/features/demos/model/demo';

/** 시안을 고르면 앞에서 고른 회원과 상관없이 시안의 값이 보이고, 메뉴로 옮기면 고른 회원이 남아야 한다. */
const page = (
  id: string
) => `Demo.context.shelf={name:'1층'};Demo.screen('${id}',(el)=>{const c=Demo.context;
  el.innerHTML='<h1>'+Demo.esc(c.member??'한서점')+' '+c.shelf.name+'</h1><button>윤책방 고르기</button>';
  el.querySelector('button').onclick=()=>{c.member='윤책방';c.shelf.name='2층';Demo.redraw()}});`;
const screen = (id: string, unit: string, from: string[]) => ({
  id,
  unit,
  menu: '대출',
  title: id,
  from,
});
const demo: Demo = {
  screens: [
    screen('loans', 'a1', ['a1i1', 'a1i2']),
    screen('returns', 'a1', ['a1i3']),
    screen('app', 'b1', ['b1i1']),
  ],
  base: { tables: [], rules: [], css: '' },
  notes: [],
  items: {},
  scripts: { a1: page('loans') + page('returns'), b1: page('app') },
  problems: [],
  unsure: [],
};
test('시안을 고르거나 다른 제품으로 옮기면 고른 것을 잊고, 같은 제품의 메뉴에서는 남긴다', async ({
  page: tab,
}) => {
  await tab.setContent(
    demoHtml({ title: '시연', label: '1차', demo, products: { a1: '관리자', b1: '앱' } })
  );
  const heading = tab.frameLocator('#demo').getByRole('heading');
  const pick = tab.frameLocator('#demo').getByRole('button');
  const menu = (name: string) => tab.locator('#nav').getByRole('button', { name }).click();
  await expect(heading).toHaveText('한서점 1층');
  await pick.click();
  await menu('returns');
  await expect(heading).toHaveText('윤책방 2층');
  await menu('app');
  await expect(heading).toHaveText('한서점 1층');
  await menu('loans');
  await pick.click();
  await expect(heading).toHaveText('윤책방 2층');
  await tab.getByLabel('시안 상태').selectOption('a1i2');
  await expect(heading).toHaveText('한서점 1층');
});

/** 목록에서 회원을 고르면 상세가 열리고, 상세에서 저장하면 자료가 바뀐다. */
const moving = `Demo.screen('loans',el=>{el.innerHTML='<h1>목록 '+Demo.db.loans.map(r=>r.state).join()+' '+(Demo.context.word??'')+'</h1><button>찾기</button><button>상세</button><button>팝업</button>';
  const [find,open,pop]=el.querySelectorAll('button');find.onclick=()=>{Demo.context.word='연체';Demo.redraw()};open.onclick=()=>Demo.go('returns',{id:'L2'});pop.onclick=()=>Demo.modal('<p>안내</p>')});
Demo.screen('returns',(el,ctx)=>{el.innerHTML='<h1>상세 '+ctx.id+'</h1><button>저장</button>';el.querySelector('button').onclick=()=>{Demo.db.loans[0].state='반납';Demo.context.word='';Demo.go('loans')}});`;
test('뒤로와 앞으로는 모든 화면에서 같은 자리에 있고, 고른 것까지 되살리되 저장은 되돌리지 않는다', async ({
  page: tab,
}) => {
  const tables = [
    {
      name: 'loans',
      note: '',
      columns: ['id', 'state'].map((name) => ({ name, values: '' })),
      rows: [['L1', '연체']],
    },
  ];
  await tab.setContent(
    demoHtml({
      title: '시연',
      label: '1차',
      demo: { ...demo, base: { ...demo.base, tables }, scripts: { a1: moving, b1: page('app') } },
      products: { a1: '관리자', b1: '앱' },
    })
  );
  const stage = tab.frameLocator('#demo');
  const heading = stage.getByRole('heading');
  const press = (name: string) => stage.getByRole('button', { name }).click();
  const back = tab.getByRole('button', { name: '뒤로' });
  const forward = tab.getByRole('button', { name: '앞으로' });
  await expect(heading).toHaveText('목록 연체');
  await expect(back).toBeDisabled();
  await expect(forward).toBeDisabled();
  await press('찾기');
  await press('상세');
  await expect(heading).toHaveText('상세 L2');
  await back.click();
  await expect(heading).toHaveText('목록 연체 연체');
  await forward.click();
  await expect(heading).toHaveText('상세 L2');
  await expect(tab.locator('#nav [aria-current=true]')).toHaveText('returns');
  await press('저장');
  await expect(heading).toHaveText('목록 반납');
  await expect(forward).toBeDisabled();
  await back.click();
  await back.click();
  // 고른 검색어는 돌아오고, 저장한 상태는 남는다.
  await expect(heading).toHaveText('목록 반납 연체');
  // 열린 팝업은 뒤로 가기 전에 닫힌다.
  await press('팝업');
  await tab.locator('#nav').getByRole('button', { name: 'app' }).click({ force: true });
  await expect(stage.getByText('안내')).toBeHidden();
  await back.click();
  await expect(heading).toHaveText('목록 반납 연체');
});

test('적어 둘 수 없는 값을 고른 시연에서도 이동은 멈추지 않는다', async ({ page: tab }) => {
  const loop = moving.replace("Demo.context.word='연체'", 'Demo.context.me=Demo.context');
  await tab.setContent(
    demoHtml({
      title: '시연',
      label: '1차',
      demo: {
        ...demo,
        base: {
          ...demo.base,
          tables: [
            { name: 'loans', note: '', columns: [{ name: 'state', values: '' }], rows: [['연체']] },
          ],
        },
        scripts: { a1: loop, b1: page('app') },
      },
      products: { a1: '관리자', b1: '앱' },
    })
  );
  const stage = tab.frameLocator('#demo');
  await stage.getByRole('button', { name: '찾기' }).click();
  await stage.getByRole('button', { name: '상세' }).click();
  await expect(stage.getByRole('heading')).toHaveText('상세 L2');
  await tab.getByRole('button', { name: '뒤로' }).click();
  await expect(stage.getByRole('heading')).toHaveText('목록 연체');
});
