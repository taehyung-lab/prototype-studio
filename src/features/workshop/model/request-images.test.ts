import { describe, expect, it } from 'vitest';
import { takeImages } from './request-images';

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

describe('AI 요청에서 이미지 꺼내기', () => {
  it('의견 캡처, 화면 표시 캡처, 첨부 이미지 순서로 꺼내고 자리에는 첨부 번호를 남긴다', () => {
    const input = {
      feedback: [{ text: '의견', capture: { png, x: 1 } }, { text: '위치 없음' }],
      marks: [{ label: '①', capture: { png } }],
      materials: [
        { name: 'figma.jpg', kind: 'image', image: jpeg },
        { name: '정책.md', kind: 'document', body: '본문' },
      ],
    };
    const { images, input: sent } = takeImages(input);
    expect(images.map((i) => i.type)).toEqual(['png', 'png', 'jpeg']);
    expect(images[2]!.base64).toBe('/9j/4AAQSkZJRg==');
    expect(sent).toEqual({
      feedback: [{ text: '의견', capture: { png: '첨부 1', x: 1 } }, { text: '위치 없음' }],
      marks: [{ label: '①', capture: { png: '첨부 2' } }],
      materials: [
        { name: 'figma.jpg', kind: 'image', image: '첨부 3' },
        { name: '정책.md', kind: 'document', body: '본문' },
      ],
    });
    // 원래 요청은 바꾸지 않는다.
    expect(input.marks[0]!.capture.png).toBe(png);
  });

  it('이미지가 없는 요청은 그대로 둔다', () => {
    const input = { sources: ['S1:1 본문'] };
    expect(takeImages(input)).toEqual({ images: [], input });
  });

  it('PNG·JPEG가 아니면 거절한다', () => {
    expect(() =>
      takeImages({ materials: [{ kind: 'image', image: 'data:image/gif;base64,R0lGOD==' }] })
    ).toThrow('image');
    expect(() =>
      takeImages({ marks: [{ capture: { png: 'https://example.com/a.png' } }] })
    ).toThrow('image');
  });

  it('10장까지 받고 11장째는 거절한다', () => {
    const ten = Array.from({ length: 10 }, () => ({ kind: 'image', image: png }));
    expect(takeImages({ materials: ten }).images).toHaveLength(10);
    expect(() => takeImages({ materials: ten, marks: [{ capture: { png } }] })).toThrow('image');
  });
});
