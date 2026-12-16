// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';
import { SAMPLE_MESSAGES } from './engine/samples.ts';
import { BANK } from './gym/index.ts';
import { defaultSettings } from './settings.ts';
import { encodeDrills } from './share/drillLink.ts';

/** axe-core WCAG A/AA rules. jsdom has no layout, so color contrast is checked by theme.test.ts instead. */
async function axeViolations(): Promise<string[]> {
  const result = await axe.run(document.body, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    rules: { 'color-contrast': { enabled: false } },
  });
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

beforeEach(() => {
  window.location.hash = '';
  localStorage.clear();
  window.scrollTo = vi.fn();
  // axe probes icon fonts with a canvas, which jsdom does not implement.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => cleanup());

describe('Second Look app', () => {
  it('checks a sample instantly, then turns it into a practice drill', async () => {
    render(<App initialSettings={defaultSettings(['en-US'])} />);
    expect(screen.getByText('Runs on your device. Your message never leaves this browser.')).toBeTruthy();

    fireEvent.click(await screen.findByRole('button', { name: 'Try a sample' }));
    const sample = SAMPLE_MESSAGES.find((s) => s.id === 'en-toll');
    if (!sample) throw new Error('sample en-toll missing');
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${sample.text.slice(0, 30).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }));

    // Rule-engine result: risk in words, highlighted evidence with tactic chips, one action.
    const result = screen.getByRole('region', { name: 'Result' });
    expect(result.querySelector('.risk-label')?.textContent).toContain('High risk');
    expect(result.querySelectorAll('mark.ev').length).toBeGreaterThan(2);
    expect(within(result).getAllByText('Urgency').length).toBeGreaterThan(0);
    expect(within(result).getByRole('heading', { name: 'Do this now' })).toBeTruthy();
    expect(within(result).getByText('reportfraud.ftc.gov')).toBeTruthy();
    // jsdom has no Worker: the classifier is unavailable and the result stays rules-only.
    expect(await within(result).findByText(/AI model check is not available/)).toBeTruthy();
    expect(await axeViolations()).toEqual([]);

    fireEvent.click(within(result).getByRole('button', { name: 'Practice this' }));
    expect(window.location.hash).toBe('#/practice');
    await act(async () => {
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    const words = await screen.findByRole('group', { name: /Practice message/ });
    expect(words.textContent).toContain('.invalid');
    // Defanged: the amount differs from the original $6.99.
    expect(words.textContent).not.toContain('$6.99');
    expect(screen.getByText(/Made from the message you checked/)).toBeTruthy();

    // Tap "hours", label it, check the answer.
    fireEvent.click(within(words).getByRole('button', { name: 'hours' }));
    fireEvent.click(screen.getByRole('button', { name: /^Urgency/ }));
    expect(within(words).getByRole('button', { name: /hours.*marked as Urgency/ }).getAttribute('aria-pressed')).toBe('true');
    expect(await axeViolations()).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Check my answer' }));
    expect(screen.getByRole('heading', { name: 'How you did' })).toBeTruthy();
    // Feedback is grouped: one card per trick, a compact score line, phrases collapsed.
    const summary = screen.getByText(/^You spotted 1 of \d+ tricks\.$/);
    const total = Number(/of (\d+)/.exec(summary.textContent ?? '')?.[1]);
    expect(total).toBeGreaterThan(1);
    expect(screen.getByText(/^Spotted: Urgency/)).toBeTruthy();
    const titles = [...document.querySelectorAll('.feedback-list .fb-title')].map((el) => el.textContent ?? '');
    expect(titles.filter((s) => s.includes('Missed:')).length).toBe(total - 1);
    expect(document.querySelectorAll('.feedback-list > li').length).toBe(total);
    expect(document.querySelectorAll('.feedback-list details[open]').length).toBe(0);
    expect(screen.getByText('Drills done: 1')).toBeTruthy();
    expect(localStorage.getItem('second-look.mastery.v1')).toContain('"step":1');
    expect(await axeViolations()).toEqual([]);
  });

  it('switches the whole interface to Korean and Spanish', async () => {
    render(<App initialSettings={defaultSettings(['en-US'])} />);
    fireEvent.click(screen.getByRole('button', { name: '한국어' }));
    expect(document.documentElement.lang).toBe('ko');
    expect(await screen.findByRole('heading', { level: 1, name: '메시지 검사' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^ES.*Español/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Revisar un mensaje' })).toBeTruthy();
    expect(await axeViolations()).toEqual([]);
  });

  it('applies text size and high contrast settings', async () => {
    render(<App initialSettings={defaultSettings(['en-US'])} />);
    fireEvent.click(screen.getByRole('button', { name: /Settings/ }));
    fireEvent.click(screen.getByRole('radio', { name: 'Extra large' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'High contrast' }));
    expect(document.documentElement.dataset.textSize).toBe('xlarge');
    expect(document.documentElement.dataset.contrast).toBe('high');
    expect(JSON.parse(localStorage.getItem('second-look.settings.v1') ?? '{}')).toMatchObject({ textSize: 'xlarge', highContrast: true });
  });

  it('asks for a message when the box is empty', async () => {
    render(<App initialSettings={defaultSettings(['en-US'])} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Check this message' }));
    expect(screen.getByRole('alert').textContent).toBe('Paste or type a message first.');
  });

  it('shows the caution line and the model note, and cuts very long input with a notice', async () => {
    render(<App initialSettings={defaultSettings(['en-US'])} />);
    const box = await screen.findByRole('textbox', { name: 'Message to check' });
    const scam = SAMPLE_MESSAGES.find((s) => s.id === 'en-toll')!.text;
    fireEvent.change(box, { target: { value: `${scam} ${'Filler words. '.repeat(200)}` } });
    fireEvent.click(screen.getByRole('button', { name: 'Check this message' }));
    const result = screen.getByRole('region', { name: 'Result' });
    expect(within(result).getByText('This message is very long. Only the first 2,000 characters were checked.')).toBeTruthy();
    expect(within(result).getByText('Highlights are warning signs, not proof. Some may be wrong.')).toBeTruthy();
    expect(within(result).getByText('What does the AI model check mean?')).toBeTruthy();
    // Only the first 2,000 characters are shown and analyzed (the input has 200 filler sentences).
    expect(result.querySelector('.message')?.textContent?.match(/Filler words\./g)?.length).toBeLessThan(200);
    expect(await axeViolations()).toEqual([]);
  });

  it('builds a family share link on the Practice screen', async () => {
    window.location.hash = '#/practice';
    render(<App initialSettings={defaultSettings(['en-US'])} />);
    fireEvent.click(await screen.findByRole('button', { name: /Send this drill to family/ }));
    const link = (await screen.findByRole('textbox', { name: 'Link to send' })) as HTMLInputElement;
    expect(link.value).toMatch(/#\/drill\?d=[A-Za-z0-9+$-]+$/);
    expect(await axeViolations()).toEqual([]);
  });

  it('opens a drill sent by family only after the user asks', async () => {
    const drills = [BANK.en[0], BANK.en[1]];
    const enc = encodeDrills(drills);
    if (!enc.ok) throw new Error(enc.reason);
    window.location.hash = `#/drill?d=${enc.encoded}`;
    render(<App initialSettings={defaultSettings(['en-US'])} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Someone in your family sent you a practice drill' })).toBeTruthy();
    expect(screen.getByText(/Drills in this link: 2/)).toBeTruthy();
    expect(await axeViolations()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Open the drill' }));
    await act(async () => {
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(window.location.hash).toBe('#/practice');
    expect(await screen.findByText(/Sent to you by family/)).toBeTruthy();
    expect(screen.getByText('More drills from this link after this one: 1')).toBeTruthy();
  });

  it('refuses a damaged family link', async () => {
    window.location.hash = '#/drill?d=garbage';
    render(<App initialSettings={defaultSettings(['en-US'])} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'This practice link could not be opened' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('damaged or incomplete');
  });

  it('offers screenshot upload and rejects a dropped file that is not an image', async () => {
    render(<App initialSettings={defaultSettings(['en-US'])} />);
    const upload = await screen.findByRole('button', { name: 'Upload a screenshot' });
    const form = upload.closest('form')!;
    const file = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    fireEvent.drop(form, { dataTransfer: { types: ['Files'], files: [file] } });
    expect(await screen.findByText('That file is not a picture. Choose a screenshot (PNG or JPEG).')).toBeTruthy();
    expect(await axeViolations()).toEqual([]);
  });
});
