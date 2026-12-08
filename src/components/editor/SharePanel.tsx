import { useCallback, useEffect, useRef, useState } from 'react';
import type { shareAvailability } from '../../lib/share/availability';
import type { ShareProvider } from '../../lib/share/handler';
import { faFacebookF, faFacebookMessenger, faTelegram, faWhatsapp, faXTwitter, type IconDefinition } from '@fortawesome/free-brands-svg-icons';
import { faDownload, faShareNodes } from '@fortawesome/free-solid-svg-icons';
import { facebookShareUrl, messengerShareUrl, shareText, telegramShareUrl, whatsappShareUrl, xShareUrl } from '../../lib/share/externalShare';
import { FaIcon } from './FaIcon';

type Availability = ReturnType<typeof shareAvailability> & { youtubePilot: boolean };
type Target = { id: string; name: string; avatar?: string };
type Post = { postId: string; permalink: string };
type Notice = { text: string; error?: boolean; permalink?: string };
const names = { facebook: 'Facebook Pages', youtube: 'YouTube Community' };
const CAPTION_LIMIT = 1500;

class ShareRequestError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

async function api<T>(provider: ShareProvider, action: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/${provider}/${action}`, { ...init, cache: 'no-store' });
  if (res.status === 204) return undefined as T;
  const body = await res.json() as { data?: T; error?: { code: string; message: string } };
  if (!res.ok || body.data === undefined) {
    throw new ShareRequestError(body.error?.code ?? 'SHARE_UNAVAILABLE', body.error?.message ?? 'Sharing is temporarily unavailable.');
  }
  return body.data;
}

function ExternalLink({ href, enabled, icon, label, onOpen }: {
  href: string; enabled: boolean; icon: IconDefinition; label: string; onOpen?: () => void;
}) {
  const web = href.startsWith('https:');
  return enabled ? (
    <a className="button secondary" href={href} onClick={onOpen}
      {...(web ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
      <FaIcon icon={icon} />{label}{web && <span className="visually-hidden"> (opens in a new tab)</span>}
    </a>
  ) : <button type="button" className="button secondary" disabled><FaIcon icon={icon} />{label}</button>;
}

export default function SharePanel({ availability, canExport, defaultCaption, link, exportBlob, download }: {
  availability: Availability;
  canExport: boolean;
  defaultCaption: string;
  link: string;
  exportBlob: () => Promise<Blob>;
  download: () => Promise<void>;
}) {
  const tabs = (['facebook', 'youtube'] as const).filter((key) =>
    availability[key] || (key === 'facebook' && availability.facebookPreview),
  );
  const [provider, setProvider] = useState<ShareProvider>(tabs[0] ?? 'facebook');
  const [caption, setCaption] = useState<string | null>(null);
  const [targets, setTargets] = useState<Target[] | null>(null);
  const [target, setTarget] = useState('');
  const [emptyReason, setEmptyReason] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState(false);
  const [notice, setNotice] = useState<Notice>();
  const captionRef = useRef<HTMLTextAreaElement>(null);
  const connectionSignal = useRef<AbortSignal | null>(null);
  const manualYouTube = provider === 'youtube' && (!availability.youtubePilot || manual);
  const facebookPreview = provider === 'facebook' && !availability.facebook;
  const text = caption ?? defaultCaption.slice(0, CAPTION_LIMIT);
  const [canShareFiles, setCanShareFiles] = useState(false);
  const [mobile, setMobile] = useState(false);
  const outgoing = shareText(text, link);
  const messenger = messengerShareUrl(link, availability.facebookAppId, mobile);

  useEffect(() => {
    const probe = new File([new Uint8Array(8)], 'card.png', { type: 'image/png' });
    setCanShareFiles(typeof navigator.canShare === 'function' && navigator.canShare({ files: [probe] }));
    setMobile(window.matchMedia('(pointer: coarse)').matches);
  }, []);

  const report = useCallback((error: unknown) => {
    if (error instanceof ShareRequestError) {
      if (error.code === 'RECONNECT') { setTargets(null); setTarget(''); }
      if (error.code === 'YOUTUBE_MANUAL') setManual(true);
    }
    setNotice({ text: error instanceof ShareRequestError ? error.message : 'Sharing is temporarily unavailable. Try again.', error: true });
  }, []);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await api<{ targets: Target[]; reason?: string }>(provider, 'targets', { signal: signal ?? null });
      if (signal?.aborted) return;
      setTargets(data.targets);
      setEmptyReason(data.reason);
      setTarget((previous) => data.targets.some((item) => item.id === previous) ? previous : '');
      setNotice(undefined);
    } catch (error) {
      if (signal?.aborted) return;
      if (error instanceof ShareRequestError && error.code === 'RECONNECT') {
        setTargets(null);
        setTarget('');
        return;
      }
      report(error);
    }
  }, [provider, report]);

  useEffect(() => {
    if (manualYouTube || facebookPreview) return;
    const controller = new AbortController();
    connectionSignal.current = controller.signal;
    void load(controller.signal);
    if (typeof BroadcastChannel !== 'function') return () => controller.abort();
    const channel = new BroadcastChannel('photocard-share');
    channel.onmessage = ({ data }) => {
      if (data?.provider !== provider) return;
      if (data.status === 'connected') void load(controller.signal);
      if (data.status === 'failed') setNotice({ text: 'Connection failed. Reopen the sign-in window to try again.', error: true });
    };
    return () => { controller.abort(); channel.close(); };
  }, [facebookPreview, load, manualYouTube, provider]);

  function chooseTab(next: ShareProvider) {
    if (provider === next) return;
    setTargets(null);
    setTarget('');
    setNotice(undefined);
    setManual(false);
    setProvider(next);
  }

  async function share() {
    if (!target || !canExport || busy) return;
    setBusy(true);
    setNotice(undefined);
    try {
      const image = await exportBlob();
      const upload = new FormData();
      upload.set('image', image, 'photocard.png');
      upload.set('caption', text);
      upload.set('target', target);
      const post = await api<Post>(provider, 'share', { method: 'POST', body: upload });
      setNotice({ text: 'Photocard published.', permalink: post.permalink });
    } catch (error) { report(error); }
    finally { setBusy(false); }
  }

  async function disconnect() {
    setBusy(true);
    try {
      await api(provider, 'disconnect', { method: 'POST' });
      setTargets(null);
      setTarget('');
      setManual(false);
      setNotice({ text: 'Account disconnected.' });
    } catch (error) { report(error); }
    finally { setBusy(false); }
  }

  async function copyCaption() {
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ text: 'Caption copied.' });
    } catch {
      captionRef.current?.focus();
      captionRef.current?.select();
      setNotice({ text: 'Caption selected. Copy it with your browser’s copy command.' });
    }
  }

  async function shareFile() {
    if (!canExport || busy) return;
    setBusy(true);
    setNotice(undefined);
    try {
      const blob = await exportBlob();
      const name = `star-news-${link.match(/\/(\d+)$/)?.[1] ?? 'photocard'}.png`;
      await navigator.share({ files: [new File([blob], name, { type: 'image/png' })], text: outgoing });
      setNotice({ text: 'Card shared.' });
    } catch (error) {
      // The person closed the share menu; nothing went wrong.
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setNotice({ text: 'The share menu did not open. Use the app buttons instead.', error: true });
      }
    } finally { setBusy(false); }
  }

  // Facebook and Messenger take only the link, so put the caption on the clipboard to paste.
  function copyForPaste() {
    if (!text) return;
    navigator.clipboard?.writeText(text).then(
      () => setNotice({ text: 'Caption copied. Paste it in the post.' }),
      () => setNotice({ text: 'Copy the caption above, then paste it in the post.' }),
    );
  }

  if (!tabs.length) return null;
  const selected = targets?.find((item) => item.id === target);
  return (
    <aside className="share-panel controls" aria-labelledby="share-heading">
      <h2 id="share-heading">Share</h2>
      <div className="share-tabs" role="tablist" aria-label="Share destination">
        {tabs.map((tab) => (
          <button key={tab} type="button" id={`share-tab-${tab}`} role="tab" aria-selected={tab === provider}
            aria-controls={`share-content-${tab}`} tabIndex={tab === provider ? 0 : -1} disabled={busy}
            onClick={() => chooseTab(tab)} onKeyDown={(e) => {
              const index = tabs.indexOf(tab);
              const next = e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs.at(-1) :
                e.key === 'ArrowLeft' ? tabs[(index + tabs.length - 1) % tabs.length] :
                e.key === 'ArrowRight' ? tabs[(index + 1) % tabs.length] : undefined;
              if (!next) return;
              e.preventDefault();
              chooseTab(next);
              document.getElementById(`share-tab-${next}`)?.focus();
            }}>{names[tab]}</button>
        ))}
      </div>
      {tabs.filter((tab) => tab !== provider).map((tab) => (
        <div key={tab} hidden role="tabpanel" id={`share-content-${tab}`} aria-labelledby={`share-tab-${tab}`} />
      ))}
      <div role="tabpanel" id={`share-content-${provider}`} aria-labelledby={`share-tab-${provider}`} aria-busy={busy}>
        {facebookPreview ? (
          <p className="field-note">Facebook sign-in will be available after the Meta app setup is approved.</p>
        ) : manualYouTube ? (
          <p className="field-note">Download the card, then open YouTube to create an image post and paste your caption.</p>
        ) : targets ? (
          <>
            <p className="field-note">Connected to {provider === 'facebook' ? 'Facebook' : 'YouTube'}.</p>
            <label htmlFor="share-target">{provider === 'facebook' ? 'Facebook Page' : 'YouTube channel'}</label>
            <div className="share-target">
              {selected?.avatar && <img src={selected.avatar} alt="" width={32} height={32} />}
              <select id="share-target" value={target} disabled={busy} onChange={(e) => setTarget(e.target.value)}>
                <option value="">Choose a destination</option>
                {targets.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </div>
            {targets.length === 0 && <p className="field-note">{emptyReason ?? 'No eligible destinations found on this account.'}</p>}
          </>
        ) : (
          <div className="share-actions">
            <a className="button secondary" href={`/api/${provider}/auth`} target="_blank" rel="noopener noreferrer">
              Connect {provider === 'facebook' ? 'Facebook' : 'YouTube'} <span className="visually-hidden">(opens in a new tab)</span>
            </a>
            <button type="button" className="button ghost" onClick={() => void load(connectionSignal.current ?? undefined)}>Check connection</button>
          </div>
        )}
        <label htmlFor="share-caption">Caption (optional)</label>
        <textarea id="share-caption" ref={captionRef} rows={4} value={text} maxLength={CAPTION_LIMIT}
          disabled={busy} aria-describedby="share-caption-help" onChange={(e) => setCaption(e.target.value)} />
        <small id="share-caption-help">{!canExport ? 'Finish the card to share it.' : 'The current photocard is included as a PNG.'}</small>
        <div className="share-actions">
          {manualYouTube ? (
            <>
              <button type="button" className="button primary" disabled={!canExport} onClick={() => void download()}>Download card</button>
              <button type="button" className="button secondary" disabled={!text} onClick={() => void copyCaption()}>Copy caption</button>
              <a href="https://www.youtube.com/" target="_blank" rel="noopener noreferrer">Open YouTube <span className="visually-hidden">(opens in a new tab)</span></a>
            </>
          ) : <button type="button" className="button primary" disabled={!canExport || !target || busy} onClick={() => void share()}>{busy ? 'Working…' : 'Share card'}</button>}
          {targets && <button type="button" className="button ghost" disabled={busy} onClick={() => void disconnect()}>Disconnect</button>}
        </div>
        {notice && <p className={`status ${notice.error ? 'tone-error' : 'tone-success'}`} aria-live="polite">
          {notice.text}{' '}
          {notice.permalink && <a href={notice.permalink} target="_blank" rel="noopener noreferrer">View post <span className="visually-hidden">(opens in a new tab)</span></a>}
        </p>}
      </div>
      <section className="external-share" aria-labelledby="external-share-heading">
        <h3 id="external-share-heading">Send to apps</h3>
        <p className="field-note">Uses the caption above and the short link {link.replace(/^https:\/\//, '')}.</p>
        {canShareFiles && (
          <button type="button" className="button primary" disabled={!canExport || busy} onClick={() => void shareFile()}>
            <FaIcon icon={faShareNodes} />Share card…
          </button>
        )}
        <div className="share-actions">
          <ExternalLink href={facebookShareUrl(link)} enabled={canExport} icon={faFacebookF} label="Facebook" onOpen={copyForPaste} />
          <ExternalLink href={whatsappShareUrl(outgoing)} enabled={canExport} icon={faWhatsapp} label="WhatsApp" />
          {messenger && <ExternalLink href={messenger} enabled={canExport} icon={faFacebookMessenger} label="Messenger" onOpen={copyForPaste} />}
          <ExternalLink href={telegramShareUrl(link, text)} enabled={canExport} icon={faTelegram} label="Telegram" />
          <ExternalLink href={xShareUrl(link, text)} enabled={canExport} icon={faXTwitter} label="X" />

        </div>
        <p className="field-note">These apps get the link and caption only. To include the card, download it and attach it.</p>
        {!manualYouTube && (
          <button type="button" className="button ghost" disabled={!canExport} onClick={() => void download()}>
            <FaIcon icon={faDownload} />Download card
          </button>
        )}
      </section>
    </aside>
  );
}
