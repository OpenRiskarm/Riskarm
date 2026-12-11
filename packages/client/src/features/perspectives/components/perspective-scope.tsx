import type { PerspectiveResponse } from "@riskarm/shared";
import type React from "react";
import { DomainLink } from "../../../shared/components/domain-link";

/** 診断観点を使えるスコープ。ドメイン固有ならそのドメインへのリンク */
export const PerspectiveScope: React.FC<{ domain: PerspectiveResponse["domain"] }> = ({
  domain,
}) => (domain ? <DomainLink domain={domain} /> : "グローバル");
