// @vitest-environment jsdom
// 파일 책임: 설치한 UI 복사본을 키트의 공통 단위 검사에 연결하고, 복사본의 앱 기본값·표시 입구를 확인한다.
import { List, ListDefaults, useListField, useListModel, type RenderFailure } from '../list';
import { DialogDefaults, defaultDialogLabels } from '../dialog';
import { checkListUiConformance } from '@boosterlab/web-kit/testing/unit/list';
import installation from '../../../../../registry-installation.json';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { useList, useListDownload, type ListPage } from '@boosterlab/web-kit/list';
import {
  arrayKeywordCodec,
  choices,
  connectSearch,
  dateRange,
  defineSearch,
  definePolicy,
  keywords,
  listSearch,
  paging,
  sort,
} from '@boosterlab/web-kit/search';
checkListUiConformance(
  { List, useListField, DialogDefaults, defaultDialogLabels },
  { registryVersion: installation.sourceRef, registryCommit: installation.sourceCommit }
);

// 아래는 이 복사본의 표시 입구(앱 기본 문구·실패 문구 단계, 값 고르는 일괄 작업, 머리글·버튼 모양 입구)를 실제 useList로 확인한다.

interface CheckRow {
  readonly id: string;
}
const checkSearch = defineSearch({
  fields: {
    page: { schema: z.number(), default: 1 },
    size: { schema: z.number(), default: 100 },
    sort: { schema: z.enum(['id']), default: 'id' },
    order: { schema: z.enum(['asc', 'desc']), default: 'desc' },
  },
  sortFirst: 'desc',
});
const rowsOf = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ id: `r${index + 1}` }));
const clientsInUse: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clientsInUse.forEach((client) => client.clear());
  clientsInUse.length = 0;
});

/** 실제 useList 하나를 바깥 감싸개(앱 기본값 등) 안에 그린다. */
function mountList(
  body: ReactNode,
  {
    fetch = async () => ({ rows: rowsOf(2), total: 2 }),
    outer = (node: ReactNode) => node,
    listProps = {},
  }: {
    readonly fetch?: () => Promise<ListPage<CheckRow>>;
    readonly outer?: (node: ReactNode) => ReactNode;
    readonly listProps?: Omit<Parameters<typeof List>[0], 'model' | 'children'>;
  } = {}
) {
  const request = vi.fn(fetch);
  function App() {
    const [url, setUrl] = useState(() => checkSearch.validateSearch({}));
    const model = useList({
      definition: checkSearch,
      urlSearch: url,
      navigate: (next) => setUrl(next),
      query: (full) => ({ queryKey: ['check-rows', full], queryFn: () => request() }),
      rowId: (row) => row.id,
    });
    return (
      <List model={model} {...listProps}>
        {body}
      </List>
    );
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clientsInUse.push(client);
  render(<QueryClientProvider client={client}>{outer(<App />)}</QueryClientProvider>);
  return request;
}

const failing = async (): Promise<ListPage<CheckRow>> => {
  throw new Error('down');
};
const appFailure: RenderFailure = () => 'APP FAILURE';

describe('ListDefaults (앱 기본 문구 → 목록 문구, 실패 문구 단계)', () => {
  it('uses app messages and app renderFailure when the list gives none, and ignores undefined local values', async () => {
    mountList(<List.Result>{null}</List.Result>, {
      fetch: failing,
      outer: (node) => (
        <ListDefaults messages={{ retry: 'Retry' }} renderFailure={appFailure}>
          {node}
        </ListDefaults>
      ),
      listProps: { messages: { retry: undefined } },
    });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('APP FAILURE' + 'Retry');
  });

  it('falls through a local undefined to the app layer, hides on null and keeps an empty string without falling back', async () => {
    const outer = (node: ReactNode) => (
      <ListDefaults renderFailure={appFailure}>{node}</ListDefaults>
    );
    mountList(<List.Result>{null}</List.Result>, {
      fetch: failing,
      outer,
      listProps: { renderFailure: () => undefined },
    });
    expect((await screen.findByRole('alert')).textContent).toContain('APP FAILURE');
    cleanup();
    mountList(<List.Result>{null}</List.Result>, {
      fetch: failing,
      outer,
      listProps: { renderFailure: () => null },
    });
    await waitFor(() => expect(document.querySelector('section[aria-busy]')).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
    cleanup();
    mountList(<List.Result>{null}</List.Result>, {
      fetch: failing,
      outer,
      listProps: { renderFailure: () => '' },
    });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).not.toContain('APP FAILURE');
    expect(alert.textContent).not.toContain('목록을 불러오지 못했습니다.');
  });

  it('merges nested defaults over outer ones and lets the list override both', async () => {
    mountList(<List.Result>{null}</List.Result>, {
      fetch: async () => ({ rows: [], total: 0 }),
      outer: (node) => (
        <ListDefaults messages={{ empty: 'outer empty', retry: 'outer retry' }}>
          <ListDefaults messages={{ empty: 'inner empty' }}>{node}</ListDefaults>
        </ListDefaults>
      ),
    });
    expect((await screen.findByText('inner empty')).getAttribute('role')).toBe('status');
    cleanup();
    mountList(<List.Result>{null}</List.Result>, {
      fetch: async () => ({ rows: [], total: 0 }),
      outer: (node) => <ListDefaults messages={{ empty: 'app empty' }}>{node}</ListDefaults>,
      listProps: { messages: { empty: 'list empty' } },
    });
    expect((await screen.findByText('list empty')).getAttribute('role')).toBe('status');
  });
});

describe('List.Table headerClassName', () => {
  it('puts sticky opaque surface on the header itself when virtualized and the same headerClassName in both modes', async () => {
    mountList(
      <List.Result>
        <List.Table
          columns={[{ key: 'id', header: 'ID', cell: (row: CheckRow) => row.id }]}
          rowId={(row: CheckRow) => row.id}
          headerClassName="bg-muted"
        />
      </List.Result>,
      {
        fetch: async () => ({ rows: rowsOf(60), total: 60 }),
      }
    );
    await waitFor(() => expect(document.querySelector('[data-virtual] thead')).not.toBeNull());
    const header = document.querySelector('thead')!;
    expect(header.className).toContain('sticky');
    expect(header.className).toContain('bg-muted');
    // 앱 색이 키트 기본 배경을 이긴다(합칠 때 같은 종류 클래스는 뒤의 것만 남는다).
    expect(header.className).not.toContain('bg-background');
    cleanup();
    mountList(
      <List.Result>
        <List.Table
          columns={[{ key: 'id', header: 'ID', cell: (row: CheckRow) => row.id }]}
          rowId={(row: CheckRow) => row.id}
          headerClassName="bg-muted"
        />
      </List.Result>
    );
    await screen.findByRole('cell', { name: 'r1' });
    expect(document.querySelector('[data-virtual]')).toBeNull();
    expect(document.querySelector('thead')!.className).toContain('bg-muted');
    expect(document.querySelector('thead')!.className).not.toContain('sticky');
  });

  it('keeps an opaque default background on the sticky header without headerClassName', async () => {
    mountList(
      <List.Result>
        <List.Table
          columns={[{ key: 'id', header: 'ID', cell: (row: CheckRow) => row.id }]}
          rowId={(row: CheckRow) => row.id}
        />
      </List.Result>,
      {
        fetch: async () => ({ rows: rowsOf(60), total: 60 }),
      }
    );
    await waitFor(() => expect(document.querySelector('[data-virtual] thead')).not.toBeNull());
    expect(document.querySelector('thead')!.className).toContain('bg-background');
  });
});

it('List.FilterDetails triggerClassName styles only the toggle button and keeps its aria wiring', async () => {
  mountList(
    <List.Filter>
      <List.FilterDetails names={[]} triggerClassName="h-7 text-xs">
        <span>more</span>
      </List.FilterDetails>
    </List.Filter>
  );
  const toggle = await screen.findByRole('button', { name: '상세 검색' });
  expect(toggle.className).toContain('h-7');
  expect(toggle.className).toContain('justify-self-start');
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
});

/** 선택 칸(shadcn Select)을 열고 이름이 같은 선택지를 실제 포인터 순서로 고른다. */
async function pick(trigger: HTMLElement, name: string) {
  await act(async () => fireEvent.click(trigger));
  const option = await screen.findByRole('option', { name });
  await act(async () => {
    fireEvent.pointerDown(option, { pointerType: 'mouse' });
    fireEvent.mouseDown(option);
    fireEvent.pointerUp(option, { pointerType: 'mouse' });
    fireEvent.mouseUp(option);
    fireEvent.click(option);
  });
  await waitFor(() => expect(trigger.getAttribute('aria-expanded')).toBe('false'));
}

/** 확인창 버튼 문구는 앱 DialogDefaults가 준다. */
const withDialog = (node: ReactNode) => (
  <DialogDefaults labels={defaultDialogLabels}>{node}</DialogDefaults>
);

describe('List.BulkSelectAction', () => {
  const options = [
    { value: 'on', label: 'On' },
    { value: 'off', label: 'Off' },
  ] as const;
  function bulk(
    run: (
      ids: readonly string[],
      choice: 'on' | 'off'
    ) => Promise<{ completedIds: readonly string[] }>,
    extra: {
      readonly noChoiceMessage?: string;
      readonly refusalReason?: (ids: readonly string[], choice: 'on' | 'off') => string | undefined;
    } = {}
  ) {
    return (
      <>
        <List.BulkSelectAction
          label="Apply"
          selectLabel="New state"
          placeholder="Choose"
          options={options}
          run={run}
          confirmMessage={(ids, choice) => `${ids.join(',')} -> ${choice}`}
          {...extra}
        />
        <List.Result>
          <List.Table
            columns={[{ key: 'id', header: 'ID', cell: (row: CheckRow) => row.id }]}
            rowId={(row: CheckRow) => row.id}
            selectionColumn
          />
        </List.Result>
      </>
    );
  }

  it('refuses without a choice using noChoiceMessage, then runs ids and the choice fixed at open and keeps the choice after success', async () => {
    const run = vi.fn(async (ids: readonly string[]) => ({ completedIds: ids }));
    mountList(bulk(run, { noChoiceMessage: 'Pick a state' }), { outer: withDialog });
    await screen.findByRole('cell', { name: 'r1' });
    fireEvent.click(screen.getAllByRole('checkbox', { name: '행 선택' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Pick a state');
    expect(screen.queryByRole('alertdialog')).toBeNull();

    const select = screen.getByRole('combobox', { name: 'New state' });
    await pick(select, 'Off');
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('r1 -> off');
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: '확인' })));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(run).toHaveBeenCalledWith(['r1'], 'off');
    expect(select.textContent).toContain('Off');
  });

  it('asks the business refusalReason with the current choice at open and the fixed choice at confirm', async () => {
    const run = vi.fn(async (ids: readonly string[]) => ({ completedIds: ids }));
    const check = vi.fn(() => undefined);
    mountList(bulk(run, { refusalReason: check }), { outer: withDialog });
    await screen.findByRole('cell', { name: 'r1' });
    fireEvent.click(screen.getAllByRole('checkbox', { name: '행 선택' })[1]!);
    await pick(screen.getByRole('combobox', { name: 'New state' }), 'On');
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    const dialog = await screen.findByRole('alertdialog');
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: '확인' })));
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(check.mock.calls).toEqual([
      [['r2'], 'on'],
      [['r2'], 'on'],
    ]);
  });
});

describe('ListDefaults refusal="alert" (요청 전 거절을 알림 창으로)', () => {
  const withAlert = (node: ReactNode) =>
    withDialog(
      <ListDefaults
        refusal="alert"
        messages={{
          selectRows: 'Select rows',
          refusalTitle: 'Notice',
          chooseValue: 'Pick a value',
        }}
      >
        {node}
      </ListDefaults>
    );
  const table = (
    <List.Result>
      <List.Table
        columns={[{ key: 'id', header: 'ID', cell: (row: CheckRow) => row.id }]}
        rowId={(row: CheckRow) => row.id}
        selectionColumn
      />
    </List.Result>
  );
  /** 떠 있는 알림 창의 제목·사유를 확인하고 [확인]으로 닫는다. */
  async function acknowledge(message: string) {
    const alert = await screen.findByRole('alertdialog', { name: 'Notice' });
    expect(alert.textContent).toContain(message);
    await act(async () => fireEvent.click(within(alert).getByRole('button', { name: '확인' })));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  }

  it('BulkAction: with nothing selected the button stays enabled and pressing it shows the alert without a request, then runs after selecting', async () => {
    const run = vi.fn(async (ids: readonly string[]) => ({ completedIds: ids }));
    mountList(
      <>
        <List.BulkAction label="Remove" run={run} />
        {table}
      </>,
      { outer: withAlert }
    );
    await screen.findByRole('cell', { name: 'r1' });
    const button = screen.getByRole('button', { name: 'Remove' }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    await acknowledge('Select rows');
    expect(run).not.toHaveBeenCalled();
    // 거절을 그 자리 글로 다시 쓰지 않는다.
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(screen.getAllByRole('checkbox', { name: '행 선택' })[0]!);
    fireEvent.click(button);
    const confirm = await screen.findByRole('alertdialog', { name: 'Remove' });
    await act(async () => fireEvent.click(within(confirm).getByRole('button', { name: '확인' })));
    await waitFor(() => expect(run).toHaveBeenCalledWith(['r1']));
  });

  it('BulkSelectAction: asks for rows first, then for the value, each in the alert, and keeps the selection', async () => {
    const run = vi.fn(async (ids: readonly string[]) => ({ completedIds: ids }));
    mountList(
      <>
        <List.BulkSelectAction
          label="Apply"
          selectLabel="New state"
          options={[{ value: 'off', label: 'Off' }]}
          run={run}
        />
        {table}
      </>,
      { outer: withAlert }
    );
    await screen.findByRole('cell', { name: 'r1' });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await acknowledge('Select rows');

    fireEvent.click(screen.getAllByRole('checkbox', { name: '행 선택' })[1]!);
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await acknowledge('Pick a value');
    expect(run).not.toHaveBeenCalled();
    expect(
      (screen.getAllByRole('checkbox', { name: '행 선택' })[1] as HTMLElement).getAttribute(
        'aria-checked'
      )
    ).toBe('true');
  });

  it('BulkAction: a business refusal at confirm shows the alert and closes the confirmation, and a failed request still stays in the confirmation', async () => {
    const check = vi
      .fn<(ids: readonly string[]) => string | undefined>()
      .mockReturnValueOnce(undefined)
      .mockReturnValueOnce('Not allowed now');
    const run = vi.fn(async (): Promise<{ completedIds: readonly string[] }> => {
      throw new Error('server down');
    });
    mountList(
      <>
        <List.BulkAction label="Remove" run={run} refusalReason={check} />
        {table}
      </>,
      { outer: withAlert }
    );
    await screen.findByRole('cell', { name: 'r1' });
    fireEvent.click(screen.getAllByRole('checkbox', { name: '행 선택' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Remove' });
    await act(async () => fireEvent.click(within(confirm).getByRole('button', { name: '확인' })));
    await acknowledge('Not allowed now');
    expect(run).not.toHaveBeenCalled();

    // 요청이 나간 뒤의 실패는 거절이 아니다. 기존처럼 확인창 안에 남는다.
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const again = await screen.findByRole('alertdialog', { name: 'Remove' });
    await act(async () => fireEvent.click(within(again).getByRole('button', { name: '확인' })));
    await waitFor(() => expect(within(again).getByRole('alert')).toBeTruthy());
    expect(screen.queryByRole('alertdialog', { name: 'Notice' })).toBeNull();
  });

  it('Download: no kind and no selected rows are refused in the alert without starting, and the selected download starts once rows are chosen', async () => {
    const started: string[] = [];
    function Download() {
      const model = useListModel();
      const control = useListDownload(model, {
        run: async (target) => {
          started.push(target.kind);
        },
      });
      return <List.Download control={control} />;
    }
    mountList(
      <>
        <Download />
        {table}
      </>,
      {
        outer: (node) =>
          withDialog(
            <ListDefaults
              refusal="alert"
              messages={{
                selectRows: 'Select rows',
                refusalTitle: 'Notice',
                chooseDownloadKind: 'Pick a kind',
              }}
            >
              {node}
            </ListDefaults>
          ),
      }
    );
    await screen.findByRole('cell', { name: 'r1' });
    fireEvent.click(screen.getByRole('button', { name: '다운로드' }));
    await acknowledge('Pick a kind');
    await pick(screen.getByRole('combobox', { name: '다운로드 종류' }), '선택 다운로드');
    fireEvent.click(screen.getByRole('button', { name: '다운로드' }));
    await acknowledge('Select rows');
    expect(started).toEqual([]);

    fireEvent.click(screen.getAllByRole('checkbox', { name: '행 선택' })[0]!);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '다운로드' })));
    await waitFor(() => expect(started).toEqual(['selected']));
  });

  it('without the setting the bulk button is disabled while nothing is selected', async () => {
    mountList(
      <>
        <List.BulkAction label="Remove" run={async (ids) => ({ completedIds: ids })} />
        {table}
      </>,
      { outer: withDialog }
    );
    await screen.findByRole('cell', { name: 'r1' });
    expect((screen.getByRole('button', { name: 'Remove' }) as HTMLButtonElement).disabled).toBe(
      true
    );
  });
});

it('does not execute a value removed from the available options after confirmation opens', async () => {
  const run = vi.fn(async (ids: readonly string[]) => ({ completedIds: ids }));
  let removeOption!: () => void;
  function DynamicBulk() {
    const [available, setAvailable] = useState(true);
    removeOption = () => setAvailable(false);
    return (
      <List.BulkSelectAction
        label="Apply"
        defaultChoice="off"
        options={available ? [{ value: 'off', label: 'Off' }] : []}
        noChoiceMessage="Choose again"
        run={run}
      />
    );
  }
  mountList(
    <>
      <DynamicBulk />
      <List.Result>
        <List.Table
          columns={[{ key: 'id', header: 'ID', cell: (row: CheckRow) => row.id }]}
          rowId={(row: CheckRow) => row.id}
          selectionColumn
        />
      </List.Result>
    </>,
    { outer: withDialog }
  );
  await screen.findByRole('cell', { name: 'r1' });
  fireEvent.click(screen.getAllByRole('checkbox', { name: '행 선택' })[0]!);
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  const dialog = await screen.findByRole('alertdialog');
  act(removeOption);
  await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: '확인' })));
  expect(run).not.toHaveBeenCalled();
  expect((await screen.findByRole('alert')).textContent).toBe('Choose again');
});

describe('listSearch 선언을 이름으로 읽는 칸', () => {
  const policy = definePolicy({
    keys: { page: 'page', pageSize: 'pageSize', sort: 'sort', order: 'order' },
    paging: { sizes: [10, 30], defaultSize: 10 },
    sortFirst: 'desc',
    keywords: { codec: arrayKeywordCodec, split: ',', pending: 'include' },
    choices: { format: 'array' },
    dateRange: {
      entry: 'paired',
      keys: { type: 'dateType', from: 'startDate', to: 'endDate', all: 'period' },
    },
  });
  const declared = connectSearch(
    listSearch({
      policy,
      fields: {
        search: keywords({ targets: ['name', 'code'] }),
        singleSearch: keywords({ targets: ['name'] }),
        statuses: choices({ values: ['on', 'off'], multiple: true }),
        period: dateRange({ types: ['created', 'updated'], defaultType: 'created' }),
        paging: paging(),
        sorting: sort({ values: ['created', 'name'], default: 'created' }),
      },
    })
  );
  function Declared({ body }: { readonly body: ReactNode }) {
    const [url, setUrl] = useState(() => declared.validateSearch({}));
    const model = useList({
      definition: declared,
      urlSearch: url,
      navigate: (next) => setUrl(next),
      query: (full) => ({
        queryKey: ['declared-rows', full],
        queryFn: async () => ({ rows: rowsOf(1), total: 1 }),
      }),
      rowId: (row: CheckRow) => row.id,
    });
    return (
      <List model={model}>
        {body}
        <output data-testid="searched">{JSON.stringify(url.search ?? null)}</output>
        <output data-testid="url">{JSON.stringify(url)}</output>
      </List>
    );
  }
  function mount(body: ReactNode, wrap: (node: ReactNode) => ReactNode = (node) => node) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    clientsInUse.push(client);
    return render(
      <QueryClientProvider client={client}>{wrap(<Declared body={body} />)}</QueryClientProvider>
    );
  }

  it('takes keys, targets, choices, sizes and sort values from the declaration and only labels from the screen', async () => {
    mount(
      <>
        <List.Period
          name="period"
          label="Period"
          valueLabels={{ created: 'T-created', updated: 'T-updated' }}
        />
        <List.Keywords
          name="search"
          label="Words"
          valueLabels={{ name: 'K-name', code: 'K-code' }}
        />
        <List.MultiSelect
          name="statuses"
          label="Status"
          valueLabels={{ on: 'S-on', off: 'S-off' }}
        />
        <List.PageSize />
        <List.SortSelect valueLabels={{ created: 'O-created', name: 'O-name' }} />
      </>
    );
    expect(await screen.findByRole('checkbox', { name: 'S-on' })).toBeDefined();
    expect(screen.getByRole('checkbox', { name: 'S-off' })).toBeDefined();
    expect(screen.getByLabelText('Period 시작')).toBeDefined();
    fireEvent.change(screen.getByLabelText('Period 시작'), { target: { value: '2026-01-01' } });
    expect((screen.getByLabelText('Period 시작') as HTMLInputElement).value).toBe('2026-01-01');
    // 선언의 구분자(,)로 나눠 칩을 추가하고 대상 문구는 화면이 준다.
    fireEvent.change(screen.getByRole('textbox', { name: 'Words' }), { target: { value: 'a,b' } });
    fireEvent.click(screen.getByRole('button', { name: /add|추가/i }));
    expect(await screen.findByText('K-name: a')).toBeDefined();
    expect(screen.getByText('K-name: b')).toBeDefined();
  });

  it('keeps typed period dates as a direct range when searching', async () => {
    mount(
      <List.Filter>
        <List.Period
          name="period"
          label="Period"
          valueLabels={{ created: 'T-created', updated: 'T-updated' }}
        />
        <List.FilterActions />
      </List.Filter>
    );
    fireEvent.change(await screen.findByLabelText('Period 시작'), {
      target: { value: '2026-01-01' },
    });
    fireEvent.change(screen.getByLabelText('Period 종료'), { target: { value: '2026-01-31' } });
    fireEvent.click(screen.getByRole('button', { name: /검색|search/i }));
    await waitFor(() => expect(screen.getByTestId('url').textContent).toContain('2026-01-31'));
  });

  it.each([
    ['singleSearch', { name: 'Group name' }],
    ['search', { name: 'Group name', code: 'Code' }],
  ])('always shows the selected keyword target for %s', async (name, valueLabels) => {
    mount(<List.Keywords name={name} label="Keywords" valueLabels={valueLabels} />);
    const target = screen.getByRole('combobox', { name: 'Keywords 검색 대상' });
    expect(target.textContent).toContain('Group name');
    fireEvent.change(screen.getByRole('textbox', { name: 'Keywords' }), {
      target: { value: 'Booster' },
    });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Keywords' }), { key: 'Enter' });
    expect(await screen.findByText('Group name: Booster')).toBeDefined();
    expect(target.textContent).toContain('Group name');
  });

  const keywordBox = () => screen.getByRole('textbox', { name: 'Words' });
  const searched = () => screen.getByTestId('searched').textContent;
  const words = (
    <List.Keywords name="search" label="Words" valueLabels={{ name: 'K-name', code: 'K-code' }} />
  );

  it('keeps the typed text when only the keyword target changes and adds it to the new target', async () => {
    mount(words);
    fireEvent.change(keywordBox(), { target: { value: 'kim' } });
    await pick(screen.getByRole('combobox', { name: 'Words 검색 대상' }), 'K-code');
    expect((keywordBox() as HTMLInputElement).value).toBe('kim');
    expect(screen.queryByText('K-name: kim')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /add|추가/i }));
    expect(await screen.findByText('K-code: kim')).toBeDefined();
  });

  it('adds and searches on Enter by default', async () => {
    mount(words);
    fireEvent.change(keywordBox(), { target: { value: 'kim' } });
    fireEvent.keyDown(keywordBox(), { key: 'Enter' });
    expect(await screen.findByText('K-name: kim')).toBeDefined();
    await waitFor(() => expect(searched()).toContain('kim'));
  });

  it('with keywordEnterSearch="when-split" adds only on a single keyword and searches when the input has the separator', async () => {
    mount(words, (node) => <ListDefaults keywordEnterSearch="when-split">{node}</ListDefaults>);
    fireEvent.change(keywordBox(), { target: { value: 'kim' } });
    fireEvent.keyDown(keywordBox(), { key: 'Enter' });
    expect(await screen.findByText('K-name: kim')).toBeDefined();
    expect(searched()).toBe('null');
    fireEvent.change(keywordBox(), { target: { value: 'lee,park' } });
    fireEvent.keyDown(keywordBox(), { key: 'Enter' });
    expect(await screen.findByText('K-name: park')).toBeDefined();
    await waitFor(() => expect(searched()).toContain('park'));
    expect(searched()).toContain('kim');
  });

  it('shows the separator hint under a keyword field that has a separator, with app wording', async () => {
    mount(words);
    expect(keywordBox().getAttribute('aria-describedby')).toBeTruthy();
    const hint = document.getElementById(keywordBox().getAttribute('aria-describedby')!);
    expect(hint?.textContent).toBe('여러 검색어는 , 로 구분해 한 번에 넣을 수 있습니다.');
    cleanup();
    mount(words, (node) => (
      <ListDefaults messages={{ keywordHint: () => 'APP HINT' }}>{node}</ListDefaults>
    ));
    expect(await screen.findByText('APP HINT')).toBeDefined();
  });

  it('refuses a name that is not that kind of field and a missing label instead of showing raw values', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => mount(<List.Period name="statuses" label="Wrong" />)).toThrow(
      /"statuses" is not a dateRange field/
    );
    expect(() =>
      mount(<List.MultiSelect name="statuses" label="Status" valueLabels={{ on: 'S-on' }} />)
    ).toThrow(/no label for "off"/);
  });

  it('lets the table read rowId and isRowSelectable from the list model', async () => {
    mount(<List.Table columns={[{ key: 'id', header: 'Id', cell: (row: CheckRow) => row.id }]} />);
    expect(await screen.findByText('r1')).toBeDefined();
    // useList에 isRowSelectable을 선언하지 않았으므로 선택 칸 열이 없다.
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});

describe('List.Table column with several sort keys', () => {
  // 한 열이 두 날짜(수정일·등록일)를 함께 보이는 표: 머리글 하나가 두 정렬 키를 맡는다.
  const datedSearch = defineSearch({
    fields: {
      page: { schema: z.number(), default: 1 },
      size: { schema: z.number(), default: 100 },
      sort: { schema: z.enum(['created', 'updated', 'name']), default: 'created' },
      order: { schema: z.enum(['asc', 'desc']), default: 'desc' },
    },
    sortFirst: 'desc',
  });
  function mountDated(initial: Record<string, unknown>) {
    const seen: Record<string, unknown>[] = [];
    function App() {
      const [url, setUrl] = useState(() => datedSearch.validateSearch(initial));
      const model = useList({
        definition: datedSearch,
        urlSearch: url,
        navigate: (next) => {
          seen.push(next);
          setUrl(datedSearch.validateSearch(next));
        },
        query: (full) => ({
          queryKey: ['dated-rows', full],
          queryFn: async () => ({ rows: rowsOf(1), total: 1 }),
        }),
        rowId: (row: CheckRow) => row.id,
      });
      return (
        <List model={model}>
          <List.Result>
            <List.Table
              columns={[
                { key: 'name', header: 'Name', cell: (row: CheckRow) => row.id, sort: 'name' },
                {
                  key: 'dates',
                  header: 'Dates',
                  cell: (row: CheckRow) => row.id,
                  sort: ['updated', 'created'],
                },
              ]}
            />
          </List.Result>
        </List>
      );
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    clientsInUse.push(client);
    render(
      <QueryClientProvider client={client}>
        <DialogDefaults labels={defaultDialogLabels}>
          <App />
        </DialogDefaults>
      </QueryClientProvider>
    );
    return seen;
  }
  // 주소는 기본값(sort=created, order=desc)을 생략하므로 기본값을 깔고 비교한다.
  const datesHeader = async () =>
    (await screen.findByRole('button', { name: /Dates/ })).closest('th')!;

  it('sorts by the first key when another column is sorted', async () => {
    const seen = mountDated({ sort: 'name', order: 'asc' });
    const header = await datesHeader();
    expect(header.getAttribute('aria-sort')).toBeNull();
    fireEvent.click(within(header).getByRole('button'));
    await waitFor(() =>
      expect({ sort: 'created', order: 'desc', ...seen.at(-1) }).toMatchObject({
        sort: 'updated',
        order: 'desc',
      })
    );
  });

  it('shows the column as sorted for each of its keys and only flips the order', async () => {
    const seen = mountDated({ sort: 'created', order: 'desc' });
    const header = await datesHeader();
    expect(header.getAttribute('aria-sort')).toBe('descending');
    fireEvent.click(within(header).getByRole('button'));
    await waitFor(() =>
      expect({ sort: 'created', order: 'desc', ...seen.at(-1) }).toMatchObject({
        sort: 'created',
        order: 'asc',
      })
    );
    cleanup();
    const again = mountDated({ sort: 'updated', order: 'asc' });
    const updated = await datesHeader();
    expect(updated.getAttribute('aria-sort')).toBe('ascending');
    fireEvent.click(within(updated).getByRole('button'));
    await waitFor(() =>
      expect({ sort: 'created', order: 'desc', ...again.at(-1) }).toMatchObject({
        sort: 'updated',
        order: 'desc',
      })
    );
  });
});
