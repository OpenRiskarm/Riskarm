import { findingDisplayTitle, hasFindingRef } from "@riskarm/shared";
import { useQuery } from "@tanstack/react-query";
import type React from "react";
import { useContext, useMemo } from "react";
import { useNavigate } from "react-router";
import { useDisplaySettingsQuery } from "../hooks/use-display-settings";
import { BASE_PATH, withoutBasePath } from "../utils/base-path";
import {
  type FindingRefResolver,
  type MarkdownRender,
  renderMarkdown,
  useMarkdownHighlighter,
} from "../utils/markdown";
import { FindingRefScopeContext, findingOptionsQuery } from "./finding-content/finding-ref-scope";
import { SectionHeadingLevelContext } from "./section-heading";

interface MarkdownViewerProps {
  content: string;
  className?: string;
  /** 再現手順など、描画方法を差し替えるとき */
  render?: MarkdownRender;
}

/**
 * 見出しは置かれた場所のレベルの下に繰り下げ、見た目は Markdown の元のレベルで決める。
 * Finding の画面（FindingRefScope の中）では、本文の参照を参照先の今のタイトルでリンクにする
 */
export const MarkdownViewer: React.FC<MarkdownViewerProps> = (props) => {
  const scope = useContext(FindingRefScopeContext);
  return scope && hasFindingRef(props.content) ? (
    <MarkdownWithFindingRefs {...props} domainId={scope.domainId} />
  ) : (
    <MarkdownHtml {...props} />
  );
};

/**
 * 参照の候補を読み終えるまでと、読めなかったときは、参照を [ ] の中の文字で表示する。
 * 読めなかったことの通知は、画面ごとに 1 つ FindingRefScope が出す
 */
const MarkdownWithFindingRefs: React.FC<MarkdownViewerProps & { domainId: number }> = ({
  domainId,
  ...props
}) => {
  const { data: options } = useQuery(findingOptionsQuery(domainId));
  const notFoundPrefix = useDisplaySettingsQuery().data?.notFoundPrefix;
  const navigate = useNavigate();
  const resolveFindingRef = useMemo<FindingRefResolver | undefined>(() => {
    if (!options) return undefined;
    const byId = new Map(options.map((option) => [option.id, option]));
    return (id) => {
      const option = byId.get(id);
      return (
        option && {
          href: `${BASE_PATH}/findings/${id}`,
          text: findingDisplayTitle(option, notFoundPrefix),
        }
      );
    };
  }, [options, notFoundPrefix]);

  // 本文は HTML として差し込むので、参照のリンクのクリックは router で処理し、ページを読み込み直さずに画面を移動する
  const handleClick = (event: React.MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0) return;
    // 修飾キー付きのクリック（新しいタブで開くなど）はブラウザの既定の動作にする
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const href = (event.target as Element).closest("a[data-finding-ref]")?.getAttribute("href");
    if (!href) return;
    event.preventDefault();
    navigate(withoutBasePath(href));
  };

  return <MarkdownHtml {...props} resolveFindingRef={resolveFindingRef} onClick={handleClick} />;
};

const MarkdownHtml: React.FC<
  MarkdownViewerProps & {
    resolveFindingRef?: FindingRefResolver;
    onClick?: (event: React.MouseEvent) => void;
  }
> = ({ content, className = "", render = renderMarkdown, resolveFindingRef, onClick }) => {
  const { version } = useMarkdownHighlighter();
  const headingLevel = useContext(SectionHeadingLevelContext);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version は言語の読み込み後に描画し直す合図
  const renderedHtml = useMemo(
    () => render(content, headingLevel, resolveFindingRef),
    [render, content, headingLevel, resolveFindingRef, version],
  );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: クリックを受けるのは中のリンク。キーボードの Enter もリンクの click になる
    // biome-ignore lint/a11y/useKeyWithClickEvents: 同上
    <div
      onClick={onClick}
      className={`max-w-none text-sm text-text-primary leading-relaxed wrap-break-word [&>:first-child]:mt-0 [&>:last-child]:mb-0 [&_[data-markdown-heading]]:font-bold [&_[data-markdown-heading]:not(:first-child)]:mt-4 [&_[data-markdown-heading]]:mb-1 [&_[data-markdown-heading='1']]:text-lg [&_[data-markdown-heading='2']]:text-base [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-1 [&_a]:text-link [&_a]:underline [&_a:hover]:text-link-hover [&_a:focus-visible]:outline-2 [&_a:focus-visible]:outline-offset-2 [&_a:focus-visible]:outline-focus [&_code]:bg-surface-sunken [&_code]:text-code-text [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded-sm [&_code]:text-xs [&_code]:font-mono [&_pre]:bg-code-block-surface [&_pre]:border [&_pre]:border-border [&_pre]:p-3 [&_pre]:overflow-x-auto [&_pre_code]:bg-transparent! [&_pre_code]:p-0! [&_pre_code]:text-code-block-text [&_blockquote]:border-l-4 [&_blockquote]:border-border-strong [&_blockquote]:pl-3 [&_blockquote]:text-text-secondary [&_img]:max-w-full [&_img]:h-auto [&_img]:border [&_img]:border-border [&_img]:my-3 [&_figure]:my-3 [&_figure]:w-fit [&_figure]:max-w-full [&_figure_img]:block [&_figure_img]:my-0 [&_figure_img]:mx-auto [&_figcaption]:mt-1 [&_figcaption]:text-center [&_figcaption]:wrap-anywhere [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-border [&_th]:p-2 [&_th]:bg-surface-raised [&_td]:border [&_td]:border-border [&_td]:p-2 [&_:is(td,th)]:wrap-anywhere ${className}`}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: Sanitized markdown preview
      dangerouslySetInnerHTML={{ __html: renderedHtml }}
    />
  );
};
