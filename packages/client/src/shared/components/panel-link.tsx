import type React from "react";
import { Link, type LinkProps } from "react-router";
import { usePanelHref } from "../hooks/use-url-panel";
import { linkClass } from "./styles";

type PanelLinkProps = Omit<LinkProps, "to" | "id"> & {
  /** パネルを開くクエリ名（`?finding=ID` の finding） */
  param: string;
  id: number;
};

/**
 * 今の画面のまま `?param=ID` のパネルを開くリンク。行のクリックやパネルを閉じたときのフォーカスの戻り先にもなる。
 * 表の列定義からは、URL に依存しないこの部品を使う（URL が変わるたびに列定義を作り直すと、セルの中身が作り直されてフォーカスが外れる）。
 * Link の props（表示の文字と別の名前で読み上げる aria-label、Tab で止めない tabIndex など）はそのまま渡す
 */
export const PanelLink: React.FC<PanelLinkProps> = ({
  param,
  id,
  className = linkClass,
  ...props
}) => {
  const panelHref = usePanelHref(param);
  return (
    <Link
      to={panelHref(id)}
      data-panel-link={panelLinkKey(param, id)}
      className={className}
      {...props}
    />
  );
};

type DetailTitleLinkProps = Omit<LinkProps, "id"> & {
  /** 行の余白のクリックで開くパネルのクエリ名（`?finding=ID` の finding） */
  param: string;
  id: number;
};

/**
 * 詳細ページがある一覧のタイトルのリンク。押すと詳細ページへ移り、行の余白のクリックでは同じ項目のパネルが開く。
 * PanelLink と同じ data 属性（data-panel-link）を持つので、行のクリックとパネルを閉じたときのフォーカスはこのリンクへ戻る（findPanelLink）
 *
 * @example
 * <DetailTitleLink to={`/findings/${f.id}`} param={FINDING_PANEL_PARAM} id={f.id}>{f.title}</DetailTitleLink>
 */
export const DetailTitleLink: React.FC<DetailTitleLinkProps> = ({
  param,
  id,
  className = linkClass,
  ...props
}) => <Link data-panel-link={panelLinkKey(param, id)} className={className} {...props} />;

const panelLinkKey = (param: string, id: number) => `${param}:${id}`;

/** パネルを閉じたときにフォーカスを戻す、一覧の中の PanelLink と DetailTitleLink */
export const findPanelLink = (param: string, id: number) =>
  document.querySelector<HTMLElement>(`[data-panel-link="${panelLinkKey(param, id)}"]`);
