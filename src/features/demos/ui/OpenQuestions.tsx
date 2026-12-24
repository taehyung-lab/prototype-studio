import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { answersText, type OpenQuestion } from '../model/plan';

/** 자료로 알 수 없어 정해야 하는 것. 이름이 같은 항목은 한 번에 답하고, 화면마다 다르면 나눠 답한다. */
export function OpenQuestions({
  questions,
  disabled,
  send,
}: {
  questions: OpenQuestion[];
  disabled: boolean;
  send: (request: string) => void;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [apart, setApart] = useState<Record<number, boolean>>({});
  const text = answersText(questions, answers);
  const long = text.length > 4000;
  const field = (key: string, label: string) => (
    <Input
      aria-label={label + ' 답'}
      placeholder="답"
      value={answers[key] ?? ''}
      onChange={(e) => setAnswers((all) => ({ ...all, [key]: e.target.value }))}
    />
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send('정해야 할 것의 답입니다.\n' + text);
      }}
    >
      {questions.map(({ name, parts }, i) => (
        <div key={i} className="demo-question">
          {name && <b>{name}</b>}
          {parts.map(({ question, where }, k) => (
            <div key={k}>
              <p>
                {question} <small>{where.join(', ')}</small>
              </p>
              {apart[i] && field(`${i}.${k}`, question)}
            </div>
          ))}
          {!apart[i] && field(String(i), name || parts[0]!.question)}
          {parts.length > 1 && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setApart((all) => ({ ...all, [i]: !all[i] }))}
            >
              {apart[i] ? '한 번에 답하기' : '물음마다 따로 답하기'}
            </Button>
          )}
        </div>
      ))}
      {long && <p role="alert">답이 너무 깁니다. 일부를 먼저 반영하세요.</p>}
      <Button type="submit" disabled={disabled || !text || long}>
        적은 답을 시연에 반영
      </Button>
    </form>
  );
}
