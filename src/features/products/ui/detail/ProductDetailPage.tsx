// 파일 책임: 상품 상세 화면. 단건 상태 판정은 상세 flow(useRecord) 한 곳이 하고, 여기서는 상태별 표현과 dt/dd 목록을 그린다.
import { failureCopyKey } from '@/shared/lib/failure-copy';
import { Detail, RecordView } from '@/shared/ui/web-kit/detail';
import { Button } from '@/shared/ui/button';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useCategoryOptions } from '../../model/use-category-options';
import { useProductDetail } from '../../model/detail/use-product-detail';
import type { Product } from '../../model/product';
import { formatDate, formatPrice } from '../format';
import { StatusBadge } from '../StatusBadge';

/** 상품 하나의 상세. 없음(missing)이면 목록으로 돌아가는 수단을 준다. */
export function ProductDetailPage({
  productId,
  onEdit,
  onBack,
}: {
  readonly productId: string;
  readonly onEdit: () => void;
  readonly onBack: () => void;
}) {
  const { t } = useTranslation();
  const state = useProductDetail(productId);
  return (
    <div className="flex flex-col gap-5">
      <Button variant="ghost" className="self-start" onClick={onBack}>
        ‹ {t('products.backToList')}
      </Button>
      <RecordView
        state={state}
        missing={
          <>
            <p>{t(failureCopyKey(state.kind === 'missing' ? state.failure : undefined))}</p>
            <Button variant="outline" onClick={onBack}>
              {t('products.backToList')}
            </Button>
          </>
        }
      >
        {(product) => <ProductDetail product={product} onEdit={onEdit} />}
      </RecordView>
    </div>
  );
}

/** 준비된 상품 내용. */
function ProductDetail({
  product,
  onEdit,
}: {
  readonly product: Product;
  readonly onEdit: () => void;
}) {
  const { t, i18n } = useTranslation();
  const categories = useCategoryOptions();
  const categoryName = categories.nameOf(product.categoryId) ?? t('common.empty');
  const item = (label: string, value: ReactNode) => (
    <Detail.Field label={label}>{value}</Detail.Field>
  );
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-6">
      <header className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">{product.name}</h1>
          <p className="mt-1 text-sm text-slate-500">
            <code>{product.code}</code>
          </p>
        </div>
        <Button onClick={onEdit}>{t('products.edit')}</Button>
      </header>
      <Detail.Fields>
        {item(t('products.fields.status'), <StatusBadge status={product.status} />)}
        {item(t('products.fields.category'), categoryName)}
        {item(t('products.fields.price'), formatPrice(product.price, i18n.language))}
        {item(t('products.fields.stock'), product.stock.toLocaleString(i18n.language))}
        {item(
          t('products.fields.options'),
          <ul>
            {product.options.map((option, index) => (
              <li key={index}>
                {option.name} (+{formatPrice(option.extraPrice, i18n.language)})
              </li>
            ))}
          </ul>
        )}
        {item(
          t('products.fields.description'),
          product.description === '' ? null : (
            <span className="whitespace-pre-wrap">{product.description}</span>
          )
        )}
        {item(t('products.fields.createdAt'), formatDate(product.createdAt, i18n.language))}
        {item(t('products.fields.updatedAt'), formatDate(product.updatedAt, i18n.language))}
      </Detail.Fields>
    </article>
  );
}
