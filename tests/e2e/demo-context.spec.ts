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
