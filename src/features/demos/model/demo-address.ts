/** 화면에 띄우거나 내려받을 HTML의 주소. 버전이 없으면 만드는 중인 시연이다. */
export const demoAddress = (id: string, version: number | undefined, pictures = true) =>
  `/__studio/demos/${id}/${version ?? 'now'}${pictures ? '?pictures=1' : ''}`;
