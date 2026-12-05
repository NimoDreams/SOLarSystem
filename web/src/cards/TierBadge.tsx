// A memecoin's tier as a button that opens why it has it, with its own numbers and the rule's link.
import { explainTier, type Rule, type RuleId, type TierFacts } from '@solarsystem/shared';
import { useId, type MouseEvent } from 'react';
import { HowLink, ruleSection } from '../how/HowLink.js';
import { useDisclosure } from './disclosure.js';
import { disclosureButton, Popover } from './Popover.js';

/** `inForce`: the rules the data's recorder runs (Data.rulesInForce); the reason states no other. */
export function TierBadge(p: { facts: TierFacts; rules: Record<RuleId, Rule>; now: number; inForce: ReadonlySet<RuleId> }) {
  const id = useId();
  const d = useDisclosure(id);
  const e = explainTier(p.facts, p.rules, p.now, { inForce: p.inForce });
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
          <HowLink className="popover-link" to={ruleSection(rule)}>
            How this works
          </HowLink>
        )}
      </Popover>
    </span>
  );
}
