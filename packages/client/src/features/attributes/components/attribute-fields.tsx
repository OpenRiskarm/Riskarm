import { ExternalLink } from "lucide-react";
import type React from "react";
import { useMemo } from "react";
import { type Control, Controller, type FieldPathByValue, type FieldValues } from "react-hook-form";
import { Link } from "react-router";
import { missingOptionLabel } from "../../../shared/components/data-table";
import { ErrorState } from "../../../shared/components/error-state";
import { MultiComboboxField } from "../../../shared/components/multi-combobox-field";
import { Skeleton } from "../../../shared/components/skeleton";
import { chipClass, labelClass, linkClass } from "../../../shared/components/styles";
import { domainPaths } from "../../../shared/domain-outlet";
import { useAuth } from "../../auth/auth-context";
import { DELETED_ATTRIBUTE_LABEL, useAttributesQuery } from "../use-attributes";

/**
 * 属性の一覧を取得できなかったときの、再試行付きの知らせ。取得できていれば undefined。
 * 属性の名前だけを使う画面（更新履歴など）が、名前の代わりの「属性を取得できません」と一緒に出す
 *
 * @example
 * const attributesError = useAttributesLoadError();
 * <PageHeader title="…" notice={attributesError} />
 */
export function useAttributesLoadError(): React.ReactNode {
  const { data, error, isFetching, refetch } = useAttributesQuery();
  if (!error || data) return undefined;
  return (
    <ErrorState
      title="属性の名前を取得できませんでした"
      error={error}
      onRetry={() => refetch()}
      retrying={isFetching}
      pageTitle={false}
    />
  );
}

/**
 * 属性の名前を小さなバッジで並べる。属性一覧に無い id（削除済み）は表示しない。
 * 属性の名前を取得している間はスケルトンを、取得できなければその旨を示す。示す属性が無ければ empty を出す
 *
 * @example
 * <AttributeBadges ids={domain.attributeIds} empty={emptyValue} />
 */
export const AttributeBadges: React.FC<{ ids: readonly number[]; empty?: React.ReactNode }> = ({
  ids,
  empty = null,
}) => {
  const { data, isError } = useAttributesQuery();
  if (ids.length > 0 && !data) {
    return isError ? (
      <span className="text-text-secondary">{missingOptionLabel("属性", { data, isError })}</span>
    ) : (
      <Skeleton className="h-5 w-16" />
    );
  }
  const attributes = (data ?? []).filter((attribute) => ids.includes(attribute.id));
  if (attributes.length === 0) return empty;
  return (
    <ul className="inline-flex flex-wrap gap-1">
      {attributes.map((attribute) => (
        <li key={attribute.id} className={`${chipClass} px-1.5`}>
          {attribute.name}
        </li>
      ))}
    </ul>
  );
};

/**
 * ドメインの属性と編集画面へのリンク。属性で該当する診断観点やテンプレートが変わることを示す。
 * 編集画面はダイアログの選択を失わないよう新しいタブで開く。戻ったときに取り直すよう、
 * 呼び出し側はドメインを refetchOnWindowFocus で取得する
 */
export const DomainAttributesNote: React.FC<{
  domainId: number;
  attributeIds: readonly number[];
}> = ({ domainId, attributeIds }) => (
  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
    <span className="text-text-secondary">ドメインの属性</span>
    {attributeIds.length > 0 ? (
      <AttributeBadges ids={attributeIds} />
    ) : (
      <span className="text-text-primary">なし</span>
    )}
    <Link
      to={domainPaths.edit(domainId)}
      target="_blank"
      rel="noopener"
      className={`${linkClass} inline-flex items-center gap-1`}
    >
      ドメインを編集
      <ExternalLink className="size-3.5" aria-hidden="true" />
      <span className="sr-only">（新しいタブで開く）</span>
    </Link>
  </div>
);

interface AttributeFieldProps<T extends FieldValues> {
  control: Control<T>;
  // 既定値を zod の default で補うフォームでは、入力の型が undefined を含む
  name: FieldPathByValue<T, number[] | undefined>;
}

/**
 * 診断観点・テンプレート・ドメインの属性を選ぶ欄（react-hook-form の欄）。
 *
 * @example
 * <AttributeField control={control} name="attributeIds" />
 */
export const AttributeField = <T extends FieldValues>({
  control,
  name,
}: AttributeFieldProps<T>): React.ReactElement => {
  const { user } = useAuth();
  const { data, error, refetch } = useAttributesQuery();
  const options = useMemo(
    () => (data ?? []).map((attribute) => ({ value: String(attribute.id), label: attribute.name })),
    [data],
  );

  if (error && !data) {
    return (
      <div>
        <span className={labelClass}>属性</span>
        <ErrorState
          title="属性を取得できませんでした"
          error={error}
          fullPage={false}
          onRetry={() => refetch()}
        />
      </div>
    );
  }
  if (!data) {
    return (
      <div aria-busy="true">
        <span className={labelClass}>属性</span>
        <Skeleton className="h-9 w-full" />
      </div>
    );
  }
  if (data.length === 0) {
    return (
      <div>
        <span className={labelClass}>属性</span>
        <p className="text-sm text-text-secondary">
          属性はまだありません。
          {user?.isAdmin && (
            <Link to="/attributes" className={`${linkClass} ml-2`}>
              属性を追加
            </Link>
          )}
        </p>
      </div>
    );
  }
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const value: number[] = field.value ?? [];
        // 過去のバージョンの内容を入れたときなど、削除された属性の id が残っていれば、外せるよう名前の代わりに示す
        const known = new Set(options.map((option) => option.value));
        const missing = value
          .map(String)
          .filter((id) => !known.has(id))
          .map((id) => ({
            value: id,
            label: DELETED_ATTRIBUTE_LABEL,
          }));
        return (
          <MultiComboboxField
            label="属性"
            ref={field.ref}
            options={missing.length > 0 ? [...options, ...missing] : options}
            value={value.map(String)}
            onChange={(next) => field.onChange(next.map(Number))}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
          />
        );
      }}
    />
  );
};
