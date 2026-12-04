// Vendored from shadcn/ui: github.com/shadcn-ui/ui, apps/v4/registry/bases/base/ui/collapsible.tsx at commit
// c1ead5c92572ce6e95dc7bb3221feaf2b3aa59a7. MIT License, Copyright (c) 2023 shadcn.
// Changed for frost (plan docs/plans/agent-ai-elements.md, Decisions 1, 2 and 6): the Base UI variant (Base UI's
// Collapsible draws no `<style>` element and makes no Trusted Types policy; Task 0's probe ran it under the chrome's
// CSP); `"use client"` is gone; `CollapsibleContent` stays mounted while closed by default (`keepMounted`), so a
// folded trace row's input and output stay in the document, hidden; no `style` prop.
import { Collapsible as CollapsiblePrimitive } from '@base-ui/react/collapsible';

type NoStyle<P> = Omit<P, 'style'>;

function Collapsible(props: NoStyle<CollapsiblePrimitive.Root.Props>) {
  return <CollapsiblePrimitive.Root data-slot="collapsible" {...props} />;
}

function CollapsibleTrigger(props: NoStyle<CollapsiblePrimitive.Trigger.Props>) {
  return <CollapsiblePrimitive.Trigger data-slot="collapsible-trigger" {...props} />;
}

function CollapsibleContent({ keepMounted = true, ...props }: NoStyle<CollapsiblePrimitive.Panel.Props>) {
  return <CollapsiblePrimitive.Panel data-slot="collapsible-content" keepMounted={keepMounted} {...props} />;
}

export { Collapsible, CollapsibleTrigger, CollapsibleContent };
