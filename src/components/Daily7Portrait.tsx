import { useId } from "react";
import s from "./Daily7.module.css";

/**
 * The portrait on a card with no photograph: a backlit figure in his team's
 * colours with his number on, and no attempt at a likeness. Coaches get a cap and headset.
 *
 * Drawn rather than an image, so it takes --tc from the card it is on, and sits
 * in the frame the way the photographs do: head high, shoulders out of the
 * bottom.
 */
export default function Portrait({ number, coach }: { number?: number; coach?: boolean }) {
  const id = useId();
  const fill = (part: string) => `url(#${id}${part})`;
  return (
    <svg className={s.portrait} viewBox="0 0 200 200" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}cloth`} x1=".18" y1="0" x2=".72" y2="1">
          <stop offset="0" className={s.clothLit} />
          <stop offset=".55" className={s.cloth} />
          <stop offset="1" className={s.clothDark} />
        </linearGradient>
        <linearGradient id={`${id}head`} x1=".1" y1="0" x2=".95" y2="1">
          <stop offset="0" className={s.headLit} />
          <stop offset=".6" className={s.head} />
          <stop offset="1" className={s.headDark} />
        </linearGradient>
        <linearGradient id={`${id}rim`} x1="0" y1="0" x2="1" y2=".25">
          <stop offset="0" stopColor="#fff" stopOpacity=".6" />
          <stop offset=".5" stopColor="#fff" stopOpacity=".1" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* Ears and neck, then the head over them. */}
      <path d="M72 66c-6-2-7 5-5 11 1 5 4 8 7 7zM128 66c6-2 7 5 5 11-1 5-4 8-7 7z" fill={fill("head")} />
      <path d="M79 88h42l2 20c4 10 14 13 24 16l-47 24-47-24c10-3 20-6 24-16z" fill={fill("head")} />
      <path d="M79 94c12 14 30 14 42 0l1 10c-12 11-32 11-44 0z" fill="#000" opacity=".28" />
      <path d="M100 30c19 0 29 12 29 30 0 11-2 20-6 28-5 10-14 16-23 16s-18-6-23-16c-4-8-6-17-6-28 0-18 10-30 29-30z" fill={fill("head")} stroke={fill("rim")} strokeWidth="1.5" />
      {coach ? (
        <>
          <path d="M14 200c1-34 10-50 34-58 13-4 23-7 32-14l20 18 20-18c9 7 19 10 32 14 24 8 33 24 34 58z" fill={fill("cloth")} stroke={fill("rim")} strokeWidth="1.6" />
          <path d="M80 122l-8 8 18 26 10-14 10 14 18-26-8-8-20 18z" className={s.collar} />
          <path d="M69 60c-2-24 12-37 31-37s33 13 31 37c-9-5-19-7-31-7s-22 2-31 7z" fill={fill("cloth")} stroke={fill("rim")} strokeWidth="1.5" />
          <path d="M66 64c8-9 21-13 34-13s26 4 34 13c-11-3-22-4-34-4s-23 1-34 4z" className={s.brim} />
          <path d="M70 78c1 14 9 22 21 23" fill="none" className={s.wire} />
          <rect x="63" y="64" width="10" height="18" rx="5" className={s.brim} />
        </>
      ) : (
        <>
          <path d="M2 200c1-36 8-54 30-61 16-5 32-7 46-18 6 14 38 14 44 0 14 11 30 13 46 18 22 7 29 25 30 61z" fill={fill("cloth")} stroke={fill("rim")} strokeWidth="1.6" />
          <path d="M78 121c6 14 38 14 44 0l6 4c-8 20-48 20-56 0z" className={s.collar} />
          <path d="M30 140c12 10 17 30 17 60M170 140c-12 10-17 30-17 60" fill="none" stroke="#000" strokeOpacity=".25" strokeWidth="1.6" />
          {number ? <text x="100" y="187" textAnchor="middle" className={s.shirt}>{number}</text> : null}
        </>
      )}
    </svg>
  );
}
