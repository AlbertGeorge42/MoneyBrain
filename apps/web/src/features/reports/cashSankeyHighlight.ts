/** hover 高亮集合：当前节点及其一跳邻居（Nivo 原生口径）。 */
import { useState } from 'react'

export function useSankeyHighlight(links: readonly { id: string; sourceId: string; targetId: string }[]) {
  const [currentNodeId, setCurrentNodeId] = useState<string | null>(null)
  const [currentLinkId, setCurrentLinkId] = useState<string | null>(null)

  const highlightedNodes = new Set<string>()
  const highlightedLinks = new Set<string>()
  if (currentLinkId) {
    const link = links.find((item) => item.id === currentLinkId)
    if (link) {
      highlightedNodes.add(link.sourceId)
      highlightedNodes.add(link.targetId)
      highlightedLinks.add(link.id)
    }
  }
  if (currentNodeId) {
    highlightedNodes.add(currentNodeId)
    for (const link of links) {
      if (link.sourceId === currentNodeId || link.targetId === currentNodeId) {
        highlightedLinks.add(link.id)
        highlightedNodes.add(link.sourceId)
        highlightedNodes.add(link.targetId)
      }
    }
  }
  const active = currentNodeId !== null || currentLinkId !== null
  return { currentNodeId, setCurrentNodeId, currentLinkId, setCurrentLinkId, highlightedNodes, highlightedLinks, active }
}

