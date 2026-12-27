import { Fragment } from "react";

const LINK = /(https:\/\/[^\s<>"]+)/;
/** Punctuation that ends the sentence, not the address. */
const TRAILING = /[.,;:!?)\]'"]+$/;

/** Plain text with its line breaks kept and https addresses made into links. */
export function LinkedText({ text }: { text: string }) {
  return text.split(LINK).map((part, i) => {
    if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
    const href = part.replace(TRAILING, "");
    return (
      <Fragment key={i}>
        <a href={href} target="_blank" rel="noopener noreferrer">{href.replace("https://", "")}</a>
        {part.slice(href.length)}
      </Fragment>
    );
  });
}
