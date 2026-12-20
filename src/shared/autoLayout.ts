import { getNodeDefaultDimensions } from './funnelMath.ts';
import type { FunnelEdge, FunnelNode, FunnelZone, NodeTypeId } from './types.ts';

const RECOVERY_AND_AUX_TYPES = new Set<NodeTypeId>([
  'voice_drop',
  'wait_delay',
  'sms_push',
  'email_resend_unopened',
  'downsell',
  'wa_read',
]);

const LOSS_TYPES = new Set<NodeTypeId>([
  'wa_no_reply',
  'delivery_failed',
  'opt_out',
  'pix_expired',
  'checkout_abandon',
  'card_declined',
  'no_show',
  'lead_lost',
  'refund_chargeback',
  'crm_tag',
]);

function getLaneWeight(node: FunnelNode, edges: FunnelEdge[]): number {
  if (LOSS_TYPES.has(node.type)) return 2;
  const incomingKinds = edges.filter((e) => e.target === node.id).map((e) => e.edgeKind);
  if (incomingKinds.length > 0 && incomingKinds.every((k) => k === 'negative')) return 2;
  if (RECOVERY_AND_AUX_TYPES.has(node.type)) return 0;
  if (incomingKinds.length > 0 && incomingKinds.every((k) => k === 'recovery')) return 0;
  return 1; // main horizontal spine
}

/**
 * Computes clean left-to-right topological positions for nodes that lack coordinates
 * or when auto-arranging an imported JSON funnel, accounting for each card's distinct size
 * and ordering main spine vs recovery vs loss branches to minimize crossing edges.
 */
export function autoLayoutFunnel(
  nodes: FunnelNode[],
  edges: FunnelEdge[],
  forceRelayout = false,
): FunnelNode[] {
  if (nodes.length === 0) return nodes;

  const hasAllCoords =
    !forceRelayout &&
    nodes.every((n) => typeof n.x === 'number' && typeof n.y === 'number' && !(n.x === 0 && n.y === 0));
  if (hasAllCoords) return nodes;

  const nodeMap = new Map<string, FunnelNode>(nodes.map((n) => [n.id, { ...n }]));
  const inDegree = new Map<string, number>(nodes.map((n) => [n.id, 0]));
  const outMap = new Map<string, string[]>(nodes.map((n) => [n.id, []]));

  for (const edge of edges) {
    if (nodeMap.has(edge.source) && nodeMap.has(edge.target) && edge.source !== edge.target) {
      inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
      outMap.get(edge.source)!.push(edge.target);
    }
  }

  // Assign column ranks using longest-path BFS from roots (ignoring back-edges from negative/recovery loops when cycles occur)
  const rank = new Map<string, number>();
  const queue: string[] = [];

  for (const node of nodes) {
    if ((inDegree.get(node.id) ?? 0) === 0 || node.category === 'traffic') {
      rank.set(node.id, 0);
      queue.push(node.id);
    }
  }

  if (queue.length === 0 && nodes.length > 0) {
    rank.set(nodes[0].id, 0);
    queue.push(nodes[0].id);
  }

  const visitedCount = new Map<string, number>();
  while (queue.length > 0) {
    const current = queue.shift()!;
    const currentRank = rank.get(current) ?? 0;
    const neighbors = outMap.get(current) ?? [];

    for (const next of neighbors) {
      const count = (visitedCount.get(next) ?? 0) + 1;
      visitedCount.set(next, count);
      if (count > nodes.length * 2) continue;

      const candidateRank = currentRank + 1;
      if ((rank.get(next) ?? -1) < candidateRank) {
        rank.set(next, candidateRank);
        queue.push(next);
      }
    }
  }

  for (const node of nodes) {
    if (!rank.has(node.id)) {
      rank.set(node.id, 0);
    }
  }

  // Group nodes by rank
  const columns = new Map<number, FunnelNode[]>();
  for (const node of nodes) {
    const r = rank.get(node.id) ?? 0;
    if (!columns.has(r)) columns.set(r, []);
    columns.get(r)!.push(nodeMap.get(node.id)!);
  }

  const COL_GAP = 105;
  const ROW_GAP = 64;
  const START_X = 70;
  const CENTER_Y = 390;

  const sortedRanks = Array.from(columns.keys()).sort((a, b) => a - b);
  let cursorX = START_X;

  for (const r of sortedRanks) {
    const colNodes = columns.get(r)!;
    // Sort within column: recovery/aux top (0), main spine middle (1), losses bottom (2)
    colNodes.sort((a, b) => {
      const wa = getLaneWeight(a, edges);
      const wb = getLaneWeight(b, edges);
      if (wa !== wb) return wa - wb;
      return a.y - b.y;
    });

    const dims = colNodes.map((n) => getNodeDefaultDimensions(n));
    const maxColWidth = Math.max(...dims.map((d) => d.width));
    const totalColHeight =
      dims.reduce((acc, d) => acc + d.height, 0) + Math.max(0, colNodes.length - 1) * ROW_GAP;
    let cursorY = Math.max(125, CENTER_Y - totalColHeight / 2);

    colNodes.forEach((node, idx) => {
      const d = dims[idx];
      node.x = Math.round(cursorX + (maxColWidth - d.width) / 2);
      node.y = Math.round(cursorY);
      cursorY += d.height + ROW_GAP;
    });

    cursorX += maxColWidth + COL_GAP;
  }

  return Array.from(nodeMap.values());
}

/**
 * Arranges nodes cleanly and updates/generates phase zones so bounding containers
 * tightly wrap their belonging cards without overlapping adjacent phases.
 */
export function autoLayoutWithZones(
  nodes: FunnelNode[],
  edges: FunnelEdge[],
  existingZones: FunnelZone[] = [],
  forceRelayout = true,
): { nodes: FunnelNode[]; zones: FunnelZone[] } {
  if (nodes.length === 0) return { nodes, zones: existingZones };

  // Record which zone each node belonged to before relayouting
  const nodeZoneMembership = new Map<string, string>();
  for (const node of nodes) {
    if (node.opsRules?.phase) {
      const byLabel = existingZones.find(
        (z) => z.label.toLowerCase() === node.opsRules!.phase!.toLowerCase(),
      );
      if (byLabel) {
        nodeZoneMembership.set(node.id, byLabel.id);
        continue;
      }
    }
    const dim = getNodeDefaultDimensions(node);
    const cx = node.x + dim.width / 2;
    const cy = node.y + dim.height / 2;
    const containing = existingZones.find(
      (z) => cx >= z.x && cx <= z.x + z.width && cy >= z.y && cy <= z.y + z.height,
    );
    if (containing) {
      nodeZoneMembership.set(node.id, containing.id);
    }
  }

  const arrangedNodes = autoLayoutFunnel(nodes, edges, forceRelayout);

  // If no existing zones, try deriving zones from opsRules.phase if present
  let nextZones = existingZones.map((z) => ({ ...z }));
  if (nextZones.length === 0) {
    const phaseMap = new Map<string, FunnelNode[]>();
    for (const n of arrangedNodes) {
      const ph = n.opsRules?.phase?.trim();
      if (!ph) continue;
      if (!phaseMap.has(ph)) phaseMap.set(ph, []);
      phaseMap.get(ph)!.push(n);
    }
    if (phaseMap.size >= 2) {
      const colors: FunnelZone['color'][] = ['emerald', 'blue', 'indigo', 'amber', 'slate'];
      let idx = 0;
      for (const [label, grp] of phaseMap.entries()) {
        const minX = Math.min(...grp.map((n) => n.x)) - 28;
        const maxX = Math.max(...grp.map((n) => n.x + getNodeDefaultDimensions(n).width)) + 28;
        const minY = Math.min(...grp.map((n) => n.y)) - 48;
        const maxY = Math.max(...grp.map((n) => n.y + getNodeDefaultDimensions(n).height)) + 28;
        nextZones.push({
          id: `zn-${idx + 1}`,
          label,
          color: colors[idx % colors.length],
          x: Math.round(minX),
          y: Math.round(minY),
          width: Math.round(Math.max(260, maxX - minX)),
          height: Math.round(Math.max(220, maxY - minY)),
        });
        idx++;
      }
      return { nodes: arrangedNodes, zones: nextZones };
    }
  }

  if (nextZones.length === 0) {
    return { nodes: arrangedNodes, zones: [] };
  }

  // Refit existing zones tightly around their member nodes
  const globalMinY = Math.min(...arrangedNodes.map((n) => n.y)) - 52;
  const globalMaxY =
    Math.max(...arrangedNodes.map((n) => n.y + getNodeDefaultDimensions(n).height)) + 32;

  const updatedZones = nextZones.map((zone) => {
    const members = arrangedNodes.filter((n) => nodeZoneMembership.get(n.id) === zone.id);
    if (members.length === 0) return zone;
    const minX = Math.min(...members.map((n) => n.x)) - 26;
    const maxX = Math.max(...members.map((n) => n.x + getNodeDefaultDimensions(n).width)) + 26;
    return {
      ...zone,
      x: Math.round(minX),
      y: Math.round(globalMinY),
      width: Math.round(Math.max(240, maxX - minX)),
      height: Math.round(Math.max(220, globalMaxY - globalMinY)),
    };
  });

  // Sort zones left-to-right and resolve horizontal overlap gently
  updatedZones.sort((a, b) => a.x - b.x);
  for (let i = 1; i < updatedZones.length; i++) {
    const prev = updatedZones[i - 1];
    const curr = updatedZones[i];
    const minAllowedX = prev.x + prev.width + 24;
    if (curr.x < minAllowedX) {
      curr.x = minAllowedX;
    }
  }

  return { nodes: arrangedNodes, zones: updatedZones };
}
