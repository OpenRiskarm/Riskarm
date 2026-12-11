import type React from "react";
import { lazy, useState } from "react";
import { ErrorState } from "./shared/components/error-state";
import { useDocumentTitle } from "./shared/hooks/use-document-title";

const LOAD_FAILURE_TITLE = "画面を読み込めませんでした";

/** 原因（ブラウザの英語の文言と URL）はログに残し、画面にはユーザーの言葉で示す */
const LoadFailure: React.FC<{ standalone: boolean; tab?: boolean }> = ({
  standalone,
  tab = false,
}) => {
  // 読み込み直すまでの間も押したことが分かるようにし、読み込みを重ねない
  const [reloading, setReloading] = useState(false);
  const failure = (
    <ErrorState
      error={new Error("通信に失敗したか、アプリが更新されました")}
      title={LOAD_FAILURE_TITLE}
      onRetry={() => {
        setReloading(true);
        window.location.reload();
      }}
      retryLabel="再読み込み"
      retrying={reloading}
      fullPage
      // タブの中身では、親の画面の見出しが h1
      pageTitle={!tab}
    />
  );
  return standalone ? <main>{failure}</main> : failure;
};

const PageLoadFailure: React.FC<{ standalone: boolean }> = ({ standalone }) => {
  useDocumentTitle(LOAD_FAILURE_TITLE);
  return <LoadFailure standalone={standalone} />;
};

/**
 * 画面を開いたときに初めて読み込む。<Suspense> の中に置く。
 * 読み込みに失敗したら（通信の失敗や、デプロイで古いファイルが消えたときなど）原因と「再読み込み」を示す。
 * lazy は失敗した結果を保持するので、「再読み込み」ではページを読み込み直す。
 * standalone は Layout の外に置く画面（報告書）に使い、main を含めて描く。
 * tab は親の画面の中に描くタブに使い、失敗しても文書の題名を変えない
 */
export function lazyPage<P extends object>(
  load: () => Promise<React.ComponentType<P>>,
  { standalone = false, tab = false }: { standalone?: boolean; tab?: boolean } = {},
): React.ComponentType<P> {
  return lazy(() =>
    load().then(
      (component) => ({ default: component }),
      (error: unknown) => {
        console.error("画面の読み込みに失敗しました", error);
        return {
          default: () =>
            tab ? (
              <LoadFailure standalone={standalone} tab />
            ) : (
              <PageLoadFailure standalone={standalone} />
            ),
        };
      },
    ),
  );
}
