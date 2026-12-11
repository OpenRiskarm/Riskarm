import type React from "react";
import { useState } from "react";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button, IconButton } from "../../../shared/components/button";
import { ErrorState } from "../../../shared/components/error-state";
import { SelectField, TextField } from "../../../shared/components/field";
import { FormFooter } from "../../../shared/components/form-section";
import { useSaveStatus } from "../../../shared/components/save-status";
import { Switch } from "../../../shared/components/switch";
import { useConfirmDelete } from "../../../shared/hooks/use-confirm-delete-action";
import type { ChannelTypeInfo, NotificationChannel } from "../api";
import {
  useChannelsQuery,
  useChannelTypesQuery,
  useCreateChannelMutation,
  useDeleteChannelMutation,
  useUpdateChannelMutation,
} from "../use-settings";

function toStringRecord(config: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.entries(config).map(([k, v]) => [k, String(v ?? "")]));
}

/** 種別ごとの入力欄。描画内容はサーバーが返す定義だけに依存する。 */
const ConfigFields: React.FC<{
  fields: ChannelTypeInfo["fields"];
  values: Record<string, string>;
  idPrefix: string;
  /** 同じ種別のチャネルが複数あっても読み上げ名が衝突しないようにする */
  groupLabel?: string;
  onChange: (name: string, value: string) => void;
}> = ({ fields, values, idPrefix, groupLabel, onChange }) => (
  <>
    {fields.map((field) => (
      <TextField
        key={field.name}
        id={`${idPrefix}-${field.name}`}
        label={field.label}
        aria-label={groupLabel ? `${field.label}（${groupLabel}）` : undefined}
        type={field.type}
        value={values[field.name] ?? ""}
        placeholder={field.placeholder}
        description={field.help}
        onChange={(e) => onChange(field.name, e.target.value)}
      />
    ))}
  </>
);

const ChannelRow: React.FC<{
  channel: NotificationChannel;
  typeInfo?: ChannelTypeInfo;
  /** 種別一覧そのものが取得できていない状態。行の設定不能と区別する */
  typesUnavailable: boolean;
}> = ({ channel, typeInfo, typesUnavailable }) => {
  const label = typeInfo?.label ?? channel.type;
  // 同種のチャネルを複数登録できるため、操作対象を ID で特定できるようにする
  const rowName = `${label} #${channel.id}`;
  const [config, setConfig] = useState(() => toStringRecord(channel.config));
  const [syncedConfig, setSyncedConfig] = useState(() => JSON.stringify(channel.config));
  const updateMutation = useUpdateChannelMutation();
  const deleteMutation = useDeleteChannelMutation();
  const confirmDelete = useConfirmDelete();
  const { markSaved, element: saveStatus } = useSaveStatus();

  // サーバー側の値が変わったら入力欄も追従させる。
  // そうしないと他タブでの変更を、古い表示値でそのまま上書きしてしまう。
  const latestConfig = JSON.stringify(channel.config);
  if (latestConfig !== syncedConfig) {
    setSyncedConfig(latestConfig);
    setConfig(toStringRecord(channel.config));
  }

  const handleDelete = () =>
    confirmDelete({
      title: `${rowName} チャネルを削除します。設定内容は復元できません。`,
      typeToConfirm: rowName,
      onConfirm: () => deleteMutation.mutate(channel.id),
    });

  return (
    <li className="flex flex-col gap-3 py-4">
      <div className="flex items-center justify-between">
        <span className="font-medium text-text-primary">{rowName}</span>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <Switch
              label="有効"
              aria-label={`${rowName} チャネルを有効にする`}
              checked={channel.enabled}
              disabled={updateMutation.isPending}
              onCheckedChange={(enabled) =>
                updateMutation.mutate({ id: channel.id, enabled }, { onSuccess: markSaved })
              }
            />
            {saveStatus}
          </div>
          <IconButton
            variant="danger"
            icon={ActionIcons.delete}
            label={`${rowName} チャネルを削除`}
            pending={deleteMutation.isPending}
            onClick={handleDelete}
          />
        </div>
      </div>

      {typeInfo ? (
        <>
          <ConfigFields
            fields={typeInfo.fields}
            values={config}
            idPrefix={`channel-${channel.id}`}
            groupLabel={rowName}
            onChange={(name, value) => setConfig((prev) => ({ ...prev, [name]: value }))}
          />
          <div>
            <Button
              variant="secondary"
              icon={ActionIcons.save}
              pending={updateMutation.isPending}
              onClick={() => updateMutation.mutate({ id: channel.id, config })}
            >
              変更を保存
            </Button>
          </div>
        </>
      ) : (
        <p role="alert" className="text-sm text-warning-text">
          {typesUnavailable
            ? "チャネル種別を取得できないため編集できません。再読み込みしてください。"
            : `種別「${channel.type}」はサーバーが対応していないため、送信も編集もできません。削除してください。`}
        </p>
      )}
    </li>
  );
};

export const NotificationChannels: React.FC = () => {
  const {
    data: types = [],
    isLoading: typesLoading,
    error: typesError,
    refetch: refetchTypes,
  } = useChannelTypesQuery();
  const { data: channels = [], isLoading, error, refetch } = useChannelsQuery();
  const createMutation = useCreateChannelMutation();

  const [newType, setNewType] = useState("");
  const [newConfig, setNewConfig] = useState<Record<string, string>>({});

  const selectedType = types.find((t) => t.type === newType);

  const handleAdd = () => {
    if (!selectedType) {
      return;
    }
    createMutation.mutate(
      { type: selectedType.type, config: newConfig },
      {
        onSuccess: () => {
          setNewType("");
          setNewConfig({});
        },
      },
    );
  };

  return (
    <>
      {typesError && (
        <ErrorState
          title="利用可能なチャネル種別の取得に失敗しました"
          error={typesError}
          onRetry={() => refetchTypes()}
        />
      )}
      {error && (
        <ErrorState
          title="通知チャネルの取得に失敗しました"
          error={error}
          onRetry={() => refetch()}
        />
      )}

      {isLoading || typesLoading ? (
        <p role="status" className="text-sm text-text-secondary">
          読み込み中...
        </p>
      ) : channels.length === 0 && !error ? (
        <p className="text-sm text-text-secondary">通知チャネルはまだありません。</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border border-y border-border">
          {channels.map((channel) => (
            <ChannelRow
              key={channel.id}
              channel={channel}
              typeInfo={types.find((t) => t.type === channel.type)}
              typesUnavailable={Boolean(typesError)}
            />
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-3">
        <SelectField
          id="new-channel-type"
          label="追加するチャネルの種別"
          value={newType}
          onChange={(e) => {
            setNewType(e.target.value);
            setNewConfig({});
          }}
        >
          <option value="">選択</option>
          {types.map((type) => (
            <option key={type.type} value={type.type}>
              {type.label}
            </option>
          ))}
        </SelectField>

        {selectedType && (
          <>
            <ConfigFields
              fields={selectedType.fields}
              values={newConfig}
              idPrefix="new-channel"
              onChange={(name, value) => setNewConfig((prev) => ({ ...prev, [name]: value }))}
            />
            <FormFooter sticky={false}>
              <Button
                variant="secondary"
                icon={ActionIcons.create}
                pending={createMutation.isPending}
                onClick={handleAdd}
              >
                チャネルを追加
              </Button>
            </FormFooter>
          </>
        )}
      </div>
    </>
  );
};
