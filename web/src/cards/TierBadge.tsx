// A memecoin's tier as a button that opens why it has it, with its own numbers and the rule's link.
import { explainTier, type Rule, type RuleId, type TierFacts } from '@solarsystem/shared';
import { useId, type MouseEvent } from 'react';
import { useDisclosure } from './disclosure.js';
import { disclosureButton, Popover } from './Popover.js';

/** The link to a rule's section of the How it works page. */
export const ruleHref = (id: RuleId | string): string => `?how=rule-${id}`;

export function TierBadge(p: { facts: TierFacts; rules: Record<RuleId, Rule>; now: number }) {
  const id = useId();
  const d = useDisclosure(id);
  const e = explainTier(p.facts, p.rules, p.now);
  const rule = e.ruleIds[0];
  const onClick = (ev: MouseEvent): void => {
    ev.stopPropagation();
    d.toggle();
  };
  return (
    <span className="tier-badge-wrap">
      <button {...disclosureButton(id, d)} className={`tier-badge tier-${p.facts.tier}`} onClick={onClick}>
        {p.facts.tier}
      </button>
      <Popover id={id} open={d.open} hide={d.hide}>
        <span className="popover-text">{e.text}</span>
        {e.pending !== null && <span className="popover-text popover-pending">{e.pending}</span>}
        {rule !== undefined && (
          <a className="popover-link" href={ruleHref(rule)}>
            How this works
          </a>
        )}
      </Popover>
    </span>
  );
}
