import { CircleAlert } from "lucide-react";

interface Props {
  words: string[];
  /** Left out once they no longer have the case: these words are all that's left of it. */
  onDiscard?: (words: string) => void;
}

/** What someone was writing when the case changed under them, to copy until they say they don't need it. */
export function UnsentWords({ words, onDiscard }: Props) {
  return words.map((text) => (
    <section key={text} className="notice notice--warning case-closure" role="alert">
      <CircleAlert size={18} aria-hidden="true" />
      <p className="case-closure__text">{onDiscard ? "The case has changed since you wrote this. Here it is" : "Here's what you were writing"}, in case you still need it.</p>
      <blockquote className="case-closure__reason">{text}</blockquote>
      {onDiscard ? <button type="button" className="ghost btn-sm" onClick={() => onDiscard(text)}>Discard</button> : null}
    </section>
  ));
}
