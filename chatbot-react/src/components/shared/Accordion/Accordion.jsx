// Accordion: expandable question/answer list where only one item is open at a time (used for FAQs).
// Styled by `components/shared/Accordion/accordion.css`. Rendered by `pages/pricing/Pricing.jsx`.
import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import './accordion.css'

/**
 * FAQ accordion. Props: `items` – array of `{ question, answer }`; `defaultOpen` – index open on first render (default 0).
 * Clicking an open item closes it; clicking another opens that one.
 * Used in: `pages/pricing/Pricing.jsx` (items=PRICING_FAQS)
 */
export default function Accordion({ items, defaultOpen = 0 }) {
  // Index of the currently expanded item (-1 means all closed).
  const [openIndex, setOpenIndex] = useState(defaultOpen)

  return (
    <div className="accordion">
      {items.map((item, index) => {
        // Whether this item is the expanded one.
        const open = index === openIndex
        return (
          <div key={item.question} className={open ? 'accordion-item is-open' : 'accordion-item'}>
            <button
              type="button"
              className="accordion-trigger"
              aria-expanded={open}
              onClick={() => setOpenIndex(open ? -1 : index)}
            >
              <span>{item.question}</span>
              <ChevronDown size={18} />
            </button>
            {open && <p className="accordion-panel">{item.answer}</p>}
          </div>
        )
      })}
    </div>
  )
}
