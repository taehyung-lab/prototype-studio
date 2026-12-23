/** AI가 글자를 읽을 수 있는 크기. 긴 시안은 줄이지 않고 위에서부터 나눈다. */
export const widest = 1300;
const tallest = 2600;
const piece = 2400;
/** 그림을 줄인 높이에서 나눌 자리. */
export const slices = (height: number) =>
  height <= tallest
    ? [{ top: 0, height }]
    : Array.from({ length: Math.ceil(height / piece) }, (_, i) => ({
        top: i * piece,
        height: Math.min(piece, height - i * piece),
      }));
