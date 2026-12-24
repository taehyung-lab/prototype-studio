import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { z } from 'zod';

/** 그림에서 읽은 글자와 자리. 자리는 그 그림의 픽셀이다. */
const readPicture = z.object({
  width: z.number(),
  height: z.number(),
  texts: z.array(
    z.object({
      text: z.string(),
      box: z.tuple([z.number(), z.number(), z.number(), z.number()]),
      words: z.array(z.object({ text: z.string(), x: z.number(), w: z.number() })),
    })
  ),
});
export type PictureText = z.infer<typeof readPicture>;

/** macOS에 들어 있는 글자 인식을 부른다. 그림을 다른 곳으로 보내지 않는다. */
const script = `ObjC.import('Vision');ObjC.import('AppKit');
function run([path]){
  const cg=$.NSImage.alloc.initWithContentsOfFile(path).CGImageForProposedRectContextHints($(),$(),$());
  const width=Number($.CGImageGetWidth(cg)),height=Number($.CGImageGetHeight(cg));
  const ask=$.VNRecognizeTextRequest.alloc.init;
  ask.recognitionLevel=0;ask.recognitionLanguages=$(['ko-KR','en-US','ja-JP']);ask.usesLanguageCorrection=false;
  $.VNImageRequestHandler.alloc.initWithCGImageOptions(cg,$.NSDictionary.dictionary).performRequestsError($([ask]),$());
  const texts=[];
  for(let i=0;i<ask.results.count;i++){
    const found=ask.results.objectAtIndex(i),best=found.topCandidates(1).objectAtIndex(0),text=best.string.js,b=found.boundingBox,words=[];
    for(const m of text.matchAll(/\\S+/g)){
      try{const w=best.boundingBoxForRangeError($.NSMakeRange(m.index,m[0].length),$()).boundingBox;words.push({text:m[0],x:w.origin.x*width,w:w.size.width*width})}catch{}
    }
    texts.push({text,box:[b.origin.x*width,(1-b.origin.y-b.size.height)*height,b.size.width*width,b.size.height*height],words});
  }
  return JSON.stringify({width,height,texts});
}`;

/** 한꺼번에 많이 띄우면 컴퓨터가 느려지므로 넷까지만 함께 읽는다. */
let busy = 0;
const waiting: (() => void)[] = [];

/** 그림 파일의 글자와 자리. macOS가 아니거나 읽지 못하면 없다. */
export async function readText(path: string): Promise<PictureText | undefined> {
  if (process.platform !== 'darwin') return undefined;
  if (busy >= 4) await new Promise<void>((enter) => waiting.push(enter));
  else busy++;
  try {
    const { stdout } = await promisify(execFile)(
      'osascript',
      ['-l', 'JavaScript', '-e', script, path],
      { timeout: 30000, maxBuffer: 20_000_000 }
    );
    return readPicture.parse(JSON.parse(stdout));
  } catch {
    return undefined;
  } finally {
    const next = waiting.shift();
    if (next) next();
    else busy--;
  }
}
