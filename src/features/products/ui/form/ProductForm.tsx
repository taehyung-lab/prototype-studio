// 파일 책임: 상품 필드·배치·옵션의 업무 값을 선언한다. 입력·검증·오류 연결은 키트 Form 부품이 맡는다.
import { Button } from '@/shared/ui/button';
import { Form } from '@/shared/ui/web-kit/form/form';
import { useTranslation } from 'react-i18next';
import type { CategoryOptions } from '../../model/use-category-options';
import { OPTION_LIMITS, type ProductFormValues } from '../../model/form/product-form';
import { PRODUCT_STATUSES } from '../../model/product';

const F = Form.of<ProductFormValues>();
/** 취소 버튼이 가는 곳(키트 Form.Cancel의 to). */
type CancelTo = Parameters<typeof Form.Cancel>[0]['to'];

/** 등록·수정의 업무 필드는 같은 선언을 사용한다. `<Form editor>` 안에 둔다. */
export function ProductFields({
  submitLabel,
  cancelTo,
  categories,
}: {
  readonly submitLabel: string;
  readonly cancelTo: CancelTo;
  readonly categories: CategoryOptions;
}) {
  const { t } = useTranslation();
  return (
    <>
      <F.Failure />
      <div className="grid gap-5 md:grid-cols-2">
        <F.Text name="name" label={t('products.fields.name')} />
        <F.Text
          name="code"
          label={t('products.fields.code')}
          description={t('products.form.codeDescription')}
        />
        <F.Select
          name="status"
          label={t('products.fields.status')}
          options={PRODUCT_STATUSES.map((value) => ({
            value,
            label: t(`products.status.${value}`),
          }))}
        />
        <F.Select
          name="categoryId"
          label={t('products.fields.category')}
          placeholder={t('products.form.chooseCategory')}
          status={categories.status}
          onRetry={categories.retry}
          options={categories.options}
        />
        <F.Text name="price" label={t('products.fields.price')} inputMode="numeric" />
        <F.Text name="stock" label={t('products.fields.stock')} inputMode="numeric" />
      </div>
      <F.Array name="options" minItems={OPTION_LIMITS.min} maxItems={OPTION_LIMITS.max}>
        {(rows) => {
          const add = () => rows.append({ name: '', extraPrice: '0' });
          return (
            <F.Section title={t('products.fields.options')}>
              {rows.items.map((_, index) => (
                <div className="grid gap-3 md:grid-cols-3" key={index}>
                  <F.Text
                    name={`options[${index}].name`}
                    label={`${t('products.fields.optionName')} ${index + 1}`}
                    onKeyDown={rows.enterAdds(add)}
                  />
                  <F.Text
                    name={`options[${index}].extraPrice`}
                    label={`${t('products.fields.optionExtraPrice')} ${index + 1}`}
                    inputMode="numeric"
                    onKeyDown={rows.enterAdds(add)}
                  />
                  {rows.canRemove && (
                    <Button variant="outline" onClick={() => rows.remove(index)}>
                      {t('products.form.removeOption', { index: index + 1 })}
                    </Button>
                  )}
                </div>
              ))}
              <Button variant="outline" disabled={!rows.canAdd} onClick={add}>
                {t('products.form.addOption')}
              </Button>
              {rows.message && <p role="alert">{rows.message}</p>}
            </F.Section>
          );
        }}
      </F.Array>
      <F.TextArea name="description" label={t('products.fields.description')} maxLength={500} />
      <div className="flex flex-wrap items-center gap-2">
        <F.Submit>{submitLabel}</F.Submit>
        <F.Cancel to={cancelTo} />
      </div>
    </>
  );
}
