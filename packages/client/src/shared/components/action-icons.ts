import {
  ArrowLeft,
  Copy,
  Download,
  Eye,
  FileText,
  History,
  ListPlus,
  type LucideIcon,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  X,
} from "lucide-react";

/** 操作ごとのアイコン。同じ操作のボタンとメニューの項目は、どの画面でもここのアイコンを使う */
export const ActionIcons = {
  /** 作成・追加。新しく作るフォームの送信も含む */
  create: Plus,
  /** 既存の値の保存 */
  save: Save,
  /** 編集・名前の変更 */
  edit: Pencil,
  delete: Trash2,
  /** 削除済みの項目と下書きの復元 */
  restore: RotateCcw,
  import: Upload,
  /** エクスポートとファイルのダウンロード */
  download: Download,
  /** 報告書と Markdown のプレビュー */
  preview: Eye,
  detail: FileText,
  history: History,
  /** 再試行と最新の内容の読み込み */
  reload: RefreshCw,
  /** 一覧の途中への挿入 */
  insert: ListPlus,
  /** 閉じる、選択や条件の解除 */
  close: X,
  back: ArrowLeft,
  copy: Copy,
} as const satisfies Record<string, LucideIcon>;
