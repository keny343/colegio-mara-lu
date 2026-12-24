import React from 'react';

/**
 * Separadores com scroll horizontal (nunca cortados no telemóvel).
 * items: [{ value, label, icon?, count? }]
 */
export function Tabs({ items, value, onChange, label, className = '' }) {
  return (
    <div className={`ui-tabs${className ? ` ${className}` : ''}`} role="tablist" aria-label={label}>
      {items.map((it) => {
        const active = it.value === value;
        return (
          <button
            key={it.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={`ui-tab${active ? ' is-active' : ''}`}
            onClick={() => onChange(it.value)}
          >
            {it.icon && <span className="ui-tab-icon" aria-hidden="true">{it.icon}</span>}
            {it.label}
            {it.count != null && <span className="ui-tab-count">{it.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
