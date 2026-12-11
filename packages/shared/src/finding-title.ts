/** 未検出の Finding のタイトルには、設定の文字（既定は「[未検出]」）を前に付ける */
export function findingDisplayTitle(
  finding: { title: string; notFound: boolean },
  notFoundPrefix: string | undefined,
): string {
  return finding.notFound && notFoundPrefix ? `${notFoundPrefix} ${finding.title}` : finding.title;
}
