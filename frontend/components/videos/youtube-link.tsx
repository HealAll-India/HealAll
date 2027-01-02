import Image from "next/image";

/**
 * A link to YouTube that ends in YouTube's logo.
 *
 * The picture is YouTube's own file, unchanged, with the clear space it must
 * keep already in it. Their rules: at least 20 px high, its own colours, on a
 * plain light background, and always a link to YouTube. Here the logo itself
 * is 24 px high in a 48 px picture.
 */
export function YouTubeLink({ href, text, className = "" }: { href: string; text: string; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`youtube-link ${className}`.trim()}>
      {text}{" "}
      <Image src="/youtube-logo.png" alt="YouTube" width={142} height={48} />
    </a>
  );
}
