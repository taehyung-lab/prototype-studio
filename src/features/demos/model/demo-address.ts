/** 화면에 띄우거나 내려받을 HTML의 주소. 버전이 없으면 만드는 중인 시연이다. */
export const demoAddress = (id: string, version: number | undefined, pictures = true) =>
  `/__studio/demos/${id}/${version ?? 'now'}${pictures ? '?pictures=1' : ''}`;
/** 시연을 여는 틀의 권한. 화면 코드의 입력 양식은 움직이게 하고, 밖으로 보내는 것은 문서의 보안 정책이 막는다. */
export const demoPermissions = 'allow-scripts allow-forms';
export const demoSandbox = 'sandbox ' + demoPermissions;
