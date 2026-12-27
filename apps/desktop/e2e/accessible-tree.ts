import type { Page } from '@playwright/test';

/** Read the accessibility tree Chromium actually exposes, including offscreen
 * descendants. DOM role queries can find controls the renderer left out. */
export async function accessibleTree(page: Page, selector: string) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Accessibility.enable');
    const { root } = await cdp.send('DOM.getDocument');
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
    const { node } = await cdp.send('DOM.describeNode', { nodeId });
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const start = nodes.find((item) => item.backendDOMNodeId === node.backendNodeId);
    if (!start) throw new Error(`Missing accessibility node for ${selector}`);
    const tree = new Map(nodes.map((item) => [item.nodeId, item]));
    const names = new Map<string, string[]>();
    const visit = (item: (typeof nodes)[number]) => {
      if (!item.ignored && item.role) {
        const role = String(item.role.value);
        const list = names.get(role) ?? [];
        list.push(String(item.name?.value ?? ''));
        names.set(role, list);
      }
      for (const id of item.childIds ?? []) {
        const child = tree.get(id);
        if (child) visit(child);
      }
    };
    visit(start);
    return (role: string) => names.get(role) ?? [];
  } finally {
    await cdp.detach();
  }
}
