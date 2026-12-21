// 파일 책임: 설치한 키트 UI(칸 틀·확인창·재시도 영역)가 공개 보장(접근성 연결·확인 관문·재시도 focus)을 깨지 않는지 /testing 검사로 확인한다.
import '@/app/i18n';
import {
  checkConfirmDialogAdapter,
  checkFieldAdapter,
  checkRetryFocusAdapter,
} from '@boosterlab/web-kit/testing';
import { describe, it } from 'vitest';
import { FieldFrame } from '@/shared/ui/web-kit/form/form';
import { Input } from '@/shared/ui/input';
import { ConfirmDialog, DialogDefaults, defaultDialogLabels } from '@/shared/ui/web-kit';
import { RetryRegion } from '@/shared/ui/web-kit/detail';

const CLASSES = {
  root: 'wk-field',
  label: 'wk-label',
  required: 'wk-required',
  description: 'wk-description',
  error: 'wk-error',
};

describe('installed kit UI', () => {
  it('FieldFrame keeps label, description and error wired to the control', async () => {
    await checkFieldAdapter(({ id, label, description, message }) => (
      <FieldFrame
        id={id}
        label={label}
        description={description}
        message={message}
        required={false}
        classes={CLASSES}
      >
        {(control) => <Input {...control} />}
      </FieldFrame>
    ));
  });

  it('ConfirmDialog opens on the stage, blocks closing while saving and saves the shown snapshot', async () => {
    await checkConfirmDialogAdapter(
      ({ open, pending, onConfirm, onCancel, children }) => (
        <DialogDefaults labels={defaultDialogLabels}>
          <ConfirmDialog
            open={open}
            pending={pending}
            title="Save?"
            confirmLabel="Save"
            cancelLabel="Cancel"
            onConfirm={onConfirm}
            onCancel={onCancel}
          >
            {children}
          </ConfirmDialog>
        </DialogDefaults>
      ),
      { confirm: 'Save', cancel: 'Cancel' }
    );
  });

  it('RetryRegion moves focus to the control only when the focused retry button disappears', async () => {
    await checkRetryFocusAdapter(({ failed, onRetry, controlId }) => (
      <RetryRegion failed={failed} onRetry={onRetry} controlId={controlId}>
        <button type="button" id={controlId}>
          content
        </button>
      </RetryRegion>
    ));
  });
});
