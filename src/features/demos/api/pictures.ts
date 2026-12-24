import { closeups, seen, slices, widest } from '../model/slices';
import { savePicture } from './demos';

type Area = { left: number; top: number; width: number; height: number };

/** 그림 하나를 저장하고 조각 이름을 위에서부터 돌려준다. 글자를 읽을 크게 본 그림도 함께 저장한다. */
export async function uploadPicture(image: Blob): Promise<string[]> {
  const bitmap = await createImageBitmap(image);
  /** from은 원래 그림의 자리, scale은 그 그림을 그릴 배율이다. */
  const save = async (
    from: Area,
    scale: number,
    quality: number,
    beside: Parameters<typeof savePicture>[1] = {}
  ) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(from.width * scale));
    canvas.height = Math.max(1, Math.round(from.height * scale));
    const context = canvas.getContext('2d')!;
    // 투명한 시안은 흰 바탕으로 둔다(JPEG에는 투명도가 없다).
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(
      bitmap,
      from.left,
      from.top,
      from.width,
      from.height,
      0,
      0,
      canvas.width,
      canvas.height
    );
    const jpeg = canvas.toDataURL('image/jpeg', quality).split(',')[1]!;
    return (await savePicture(jpeg, beside)).name;
  };
  const scale = Math.min(1, widest / bitmap.width);
  const natural = Math.min(1, seen / bitmap.width);
  const sharp = Math.min(1, (2 * seen) / bitmap.width);
  const names: string[] = [];
  for (const { top, height } of slices(Math.max(1, Math.round(bitmap.height * scale)))) {
    const from = { left: 0, top: top / scale, width: bitmap.width, height: height / scale };
    const parts: string[] = [];
    for (const c of closeups(bitmap.width * natural, from.height * natural))
      parts.push(
        await save(
          {
            left: c.left / natural,
            top: from.top + c.top / natural,
            width: c.width / natural,
            height: c.height / natural,
          },
          2 * natural,
          0.9
        )
      );
    names.push(
      await save(from, scale, 0.85, { closeups: parts, sharp: await save(from, sharp, 0.92) })
    );
  }
  bitmap.close();
  return names;
}
/** 자료 안에 글자로 담긴 그림(data URL). 외부 주소의 그림은 불러오지 않는다. */
export async function uploadDataUrl(url: string) {
  if (!/^data:image\//.test(url)) throw Error('자료 안에 들어 있지 않은 그림이 있습니다.');
  return uploadPicture(await (await fetch(url)).blob());
}
