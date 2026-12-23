import { slices, widest } from '../model/slices';
import { savePicture } from './demos';

/** 그림 하나를 저장하고 조각 이름을 위에서부터 돌려준다. */
export async function uploadPicture(image: Blob): Promise<string[]> {
  const bitmap = await createImageBitmap(image);
  const scale = Math.min(1, widest / bitmap.width);
  const names: string[] = [];
  for (const { top, height } of slices(Math.max(1, Math.round(bitmap.height * scale)))) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = height;
    const context = canvas.getContext('2d')!;
    // 투명한 시안은 흰 바탕으로 둔다(JPEG에는 투명도가 없다).
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, height);
    context.drawImage(
      bitmap,
      0,
      top / scale,
      bitmap.width,
      height / scale,
      0,
      0,
      canvas.width,
      height
    );
    const { name } = await savePicture(canvas.toDataURL('image/jpeg', 0.85).split(',')[1]!);
    names.push(name);
  }
  bitmap.close();
  return names;
}
/** 자료 안에 글자로 담긴 그림(data URL). 외부 주소의 그림은 불러오지 않는다. */
export async function uploadDataUrl(url: string) {
  if (!/^data:image\//.test(url)) throw Error('자료 안에 들어 있지 않은 그림이 있습니다.');
  return uploadPicture(await (await fetch(url)).blob());
}
