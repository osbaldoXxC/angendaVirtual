import type { Ref } from "react";
import { connectionMessages } from "../../../config/connection-messages";
import { images } from "./brand-assets";
import type { Locale } from "./messages";
import { Glyph } from "./WorkspaceNavigation";

export function ConnectionPanel({
  locale,
  titleRef,
  retry,
  signIn,
}: {
  locale: Locale;
  titleRef: Ref<HTMLHeadingElement>;
  retry: () => void;
  signIn: () => void;
}) {
  const t = connectionMessages[locale];
  return (
    <section
      className="auth-panel connection-panel"
      aria-labelledby="connection-title"
    >
      <img src={images.offline} width="1536" height="1024" alt="" />
      <h1 id="connection-title" ref={titleRef} tabIndex={-1}>
        {t.title}
      </h1>
      <p role="alert">{t.detail}</p>
      <button type="button" className="primary" onClick={retry}>
        <Glyph name="retry" />
        {t.retry}
      </button>
      <button type="button" onClick={signIn}>
        <Glyph name="back" />
        {t.signIn}
      </button>
    </section>
  );
}
