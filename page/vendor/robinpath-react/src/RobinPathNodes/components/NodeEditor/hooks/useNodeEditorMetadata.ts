import { useMemo } from "react";
import { getNodeMetadataSync, type NodeMetadata } from "../../../utils/metadataUtils";
import type { ASTNode } from "../../../types";
import { useRobinPathOps } from "../../../contexts/RobinPathOpsContext";

export function useNodeEditorMetadata(
  selectedNode: ASTNode | null,
  nodeKey: string | null,
  script: string | undefined
) {
  const { moduleLookup } = useRobinPathOps();

  // Compute metadata synchronously for instant display
  const metadata = useMemo((): NodeMetadata | null => {
    if (!selectedNode) return null;
    return getNodeMetadataSync(selectedNode, moduleLookup);
  }, [selectedNode, moduleLookup]);

  // No loading state needed since it's synchronous
  const loadingMetadata = false;

  return { metadata, loadingMetadata };
}
