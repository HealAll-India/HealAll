import { CircleAlert } from "lucide-react";

interface Props {
  words: string[];
  /** Left out where there's nothing else on the page to make room for. */
  onDiscard?: (words: string) => void;
}

/** What someone was writing when the case changed under them, to copy until they say they don't need it. */
export function UnsentWords({ words, onDiscard }: Props) {
  return words.map((text) => (
    <section key={text} className="notice notice--warning case-closure" role="alert">
      <CircleAlert size={18} aria-hidden="true" />
      <p>The case has changed since you wrote this. Here it is, in case you still need it.</p>
      <blockquote className="case-closure__reason">{text}</blockquote>
      {onDiscard ? <button type="button" className="ghost btn-sm" onClick={() => onDiscard(text)}>Discard</button> : null}
    </section>
  ));
}
