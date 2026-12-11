import type React from "react";
import { useDomainOutlet } from "../../../shared/domain-outlet";
import type { EndpointRelatedSection } from "../components/endpoint-form-panel";
import { EndpointTable } from "../components/endpoint-table";

export const DomainEndpointsTab: React.FC<{ relatedSection: EndpointRelatedSection }> = ({
  relatedSection,
}) => {
  const { domain } = useDomainOutlet();
  return (
    <EndpointTable
      domainId={domain.id}
      domainUrl={domain.url}
      readOnly={domain.deleted}
      relatedSection={relatedSection}
    />
  );
};
