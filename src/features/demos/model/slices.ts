/** 화면 전체를 볼 때의 크기. 긴 시안은 줄이지 않고 위에서부터 나눈다. */
export const widest = 1300;
/** 시안을 화면에 보이는 크기로 볼 때의 폭. 두 배로 내보낸 시안도 이 폭으로 본다. */
export const seen = 1440;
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

/**
 * 작은 글자까지 읽도록 크게 볼 조각의 자리. 화면 전체 그림만 주면 AI가 10픽셀쯤 되는 글자를 자주 틀린다.
 * 줄이나 낱말이 잘려도 이웃 조각에서 읽히게 조금씩 겹친다.
 */
export function closeups(width: number, height: number) {
  const cut = (size: number, length: number, overlap: number) => {
    const count = Math.max(1, Math.ceil((size - overlap) / (length - overlap)));
    return Array.from({ length: count }, (_, i) => {
      const start = Math.max(0, Math.min(i * (length - overlap), size - length));
      return { start, length: Math.min(length, size) };
    });
  };
  return cut(height, 640, 40).flatMap((y) =>
    cut(width, 760, 80).map((x) => ({
      left: x.start,
      top: y.start,
      width: x.length,
      height: y.length,
    }))
  );
}
