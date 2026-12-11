import type React from "react";
import { Link } from "react-router";
import { domainPaths } from "../domain-outlet";
import { DeletedBadge } from "./badge";
import { linkClass } from "./styles";

/**
 * 一覧のセルなどに置く、ドメインの概要へのリンク。削除されたドメインには DeletedBadge を添える。
 * 置き場所の幅に収まらない名前は 1 行で省略し、全文を title で示す
 */
export const DomainLink: React.FC<{ domain: { id: number; name: string; deleted: boolean } }> = ({
  domain,
}) => (
  <span className="inline-flex max-w-full items-center gap-2">
    <Link
      to={domainPaths.overview(domain.id)}
      title={domain.name}
      className={`${linkClass} min-w-0 truncate`}
    >
      {domain.name}
    </Link>
    {domain.deleted && <DeletedBadge />}
  </span>
);
