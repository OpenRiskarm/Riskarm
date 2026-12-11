import type { ReportHeader } from "@riskarm/shared";
import type React from "react";

/** 縦の紙面の帯の幅と高さの比（1131px × 95px） */
export const REPORT_HEADER_ASPECT = 1131 / 95;

/**
 * 報告書の各ページのヘッダーの帯。ロゴは帯に対する割合で置き、幅はロゴの縦横比で決まる。
 * 大きさは className で指定する（紙面では高さ 95px、設定画面では紙面と同じ縦横比）
 */
export const ReportHeaderBand: React.FC<{
  header: ReportHeader;
  className: string;
  children?: React.ReactNode;
}> = ({ header, className, children }) => (
  <div
    className={`relative overflow-hidden ${className}`}
    style={{
      backgroundImage: `linear-gradient(to right, ${header.reportHeaderColorStart}, ${header.reportHeaderColorEnd})`,
    }}
  >
    {header.reportHeaderLogo && (
      <img
        src={header.reportHeaderLogo}
        alt=""
        className="absolute w-auto max-w-none"
        style={{
          left: `${header.reportHeaderLogoX}%`,
          top: `${header.reportHeaderLogoY}%`,
          height: `${header.reportHeaderLogoHeight}%`,
        }}
      />
    )}
    {children}
  </div>
);
