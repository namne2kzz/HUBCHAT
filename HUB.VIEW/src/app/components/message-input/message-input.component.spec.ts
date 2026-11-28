import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ConfigService } from '../../core/services/config.service';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComposerSubmit, MessageInputComponent } from './message-input.component';
import { MessageFormat } from '../../models/message.model';
import { DirectoryUser } from '../../models/directory.model';

/**
 * Covers the message composer.
 *
 * The key handling is the substance here: Enter sends in normal mode but inserts a newline in code
 * mode, and Ctrl/Cmd+Enter sends in either. Get one cell of that matrix wrong and either a
 * half-written message goes out, or the send key stops working and nothing says why.
 */
describe('MessageInputComponent', () => {
  let fixture: ComponentFixture<MessageInputComponent>;
  let component: MessageInputComponent;
  let sent: ComposerSubmit[];

  /** Reaches protected members the template drives. */
  const inner = () => component as unknown as {
    body: { (): string; set(v: string): void };
    codeMode: { (): boolean; set(v: boolean): void };
    codeLang: { (): string; set(v: string): void };
    formatOpen: () => boolean;
    toggleFormatBar(): void;
    limitHit: () => boolean;
    canSend: () => boolean;
    remaining: () => number;
    MAX_LEN: number;
    submit(): void;
    onInput(e: Event): void;
    onKeydown(e: KeyboardEvent): void;
    toggleCodeBlock(): void;
    bold(): void;
    italic(): void;
    bullet(): void;
    quote(): void;
    numbered(): void;
  };

  /** Types into the real textarea so onInput sees a genuine event target. */
  const type = (value: string) => {
    const ta = fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
    ta.value = value;
    inner().onInput({ target: ta } as unknown as Event);
    fixture.detectChanges();
  };

  const press = (key: string, modifiers: Partial<KeyboardEventInit> = {}) => {
    // cancelable is required for preventDefault to register on a synthetic event; without it
    // defaultPrevented stays false however the handler behaves.
    const event = new KeyboardEvent('keydown', { key, cancelable: true, ...modifiers });
    inner().onKeydown(event);
    fixture.detectChanges();
    return event;
  };

  beforeEach(async () => {
    localStorage.clear(); // drafts (CF-17) persist here; isolate each test
    await TestBed.configureTestingModule({
      imports: [MessageInputComponent],
      providers: [
        // PresenceService reads apiBaseUrl at construction; without a stub the real
        // ConfigService has no loaded config and the component dies before any assertion.
        { provide: ConfigService, useValue: { apiBaseUrl: '', hubUrl: '', dashboardUrl: '' } },
provideHttpClient(), provideHttpClientTesting()], // FileService (attachments) needs HttpClient
    }).compileComponents();

    fixture = TestBed.createComponent(MessageInputComponent);
    component = fixture.componentInstance;
    sent = [];
    component.send.subscribe(v => sent.push(v));
    fixture.detectChanges();
  });

  afterEach(() => localStorage.clear());

  it('should create', () => expect(component).toBeTruthy());

  describe('sending', () => {
    it('emits the typed body', () => {
      type('hello world');

      inner().submit();

      expect(sent.length).toBe(1);
      expect(sent[0].body).toBe('hello world');
      expect(sent[0].format).toBe(MessageFormat.Markdown);
    });

    it('does not emit for an empty body', () => {
      inner().submit();

      expect(sent.length).toBe(0);
    });

    it('does not emit for a whitespace-only body', () => {
      // Otherwise pressing Enter on a stray space posts a blank message the server then rejects.
      type('   \n  ');

      inner().submit();

      expect(sent.length).toBe(0);
    });

    it('trims the body before sending', () => {
      type('  padded  ');

      inner().submit();

      expect(sent[0].body).toBe('padded');
    });

    it('clears the composer after sending', () => {
      type('hello');

      inner().submit();

      expect(inner().body()).toBe('');
      expect(inner().canSend()).toBeFalse();
    });

    it('reports whether there is anything to send', () => {
      expect(inner().canSend()).toBeFalse();

      type('x');
      expect(inner().canSend()).toBeTrue();

      type('   ');
      expect(inner().canSend()).toBeFalse();
    });
  });

  describe('key handling in normal mode', () => {
    it('sends on Enter', () => {
      type('hello');

      const event = press('Enter');

      expect(sent.length).toBe(1);
      // preventDefault stops the newline being inserted as well as sending.
      expect(event.defaultPrevented).toBeTrue();
    });

    it('does not send on Shift+Enter', () => {
      type('hello');

      const event = press('Enter', { shiftKey: true });

      expect(sent.length).toBe(0);
      expect(event.defaultPrevented).toBeFalse();
    });

    it('sends on Ctrl+Enter as well', () => {
      type('hello');

      press('Enter', { ctrlKey: true });

      expect(sent.length).toBe(1);
    });

    it('signals typing on an ordinary keystroke', () => {
      let typingCount = 0;
      component.typing.subscribe(() => typingCount++);

      press('a');

      expect(typingCount).toBe(1);
    });

    it('does not signal typing on the send keystroke', () => {
      // The message is on its way, so broadcasting "still typing" would leave the indicator lit
      // after the message appeared.
      let typingCount = 0;
      component.typing.subscribe(() => typingCount++);
      type('hello');

      press('Enter');

      expect(typingCount).toBe(0);
    });
  });

  describe('code-block mode', () => {
    it('switches on when the composer contains only a fence', () => {
      type('```');

      expect(inner().codeMode()).toBeTrue();
      // The fence itself is consumed — it becomes the wrapper, not part of the body.
      expect(inner().body()).toBe('');
    });

    it('does not switch on for a fence mid-message', () => {
      type('see ```');

      expect(inner().codeMode()).toBeFalse();
    });

    it('inserts a newline on plain Enter instead of sending', () => {
      type('```');
      type('const x = 1;');

      const event = press('Enter');

      // Inverted from normal mode: a code block is multi-line by nature, so Enter has to be free.
      expect(sent.length).toBe(0);
      expect(event.defaultPrevented).toBeFalse();
    });

    it('sends on Ctrl+Enter', () => {
      type('```');
      type('const x = 1;');

      press('Enter', { ctrlKey: true });

      expect(sent.length).toBe(1);
    });

    it('sends on Cmd+Enter for mac keyboards', () => {
      type('```');
      type('const x = 1;');

      press('Enter', { metaKey: true });

      expect(sent.length).toBe(1);
    });

    it('wraps the body in a fenced block when sending', () => {
      type('```');
      type('const x = 1;');

      inner().submit();

      expect(sent[0].body).toBe('```\nconst x = 1;\n```');
    });

    it('includes the language hint when one is set', () => {
      type('```');
      inner().codeLang.set('ts');
      type('const x = 1;');

      inner().submit();

      expect(sent[0].body).toBe('```ts\nconst x = 1;\n```');
    });

    it('leaves code mode after sending', () => {
      type('```');
      type('code');

      inner().submit();

      // Otherwise the next ordinary message would silently go out as a code block.
      expect(inner().codeMode()).toBeFalse();
      expect(inner().codeLang()).toBe('');
    });

    it('exits on backspace in an empty code block', () => {
      type('```');

      press('Backspace');

      // The only way back out with the keyboard, since the fence that opened it was consumed.
      expect(inner().codeMode()).toBeFalse();
    });

    it('does not exit on backspace when the block has content', () => {
      type('```');
      type('code');

      press('Backspace');

      expect(inner().codeMode()).toBeTrue();
    });

    it('toggles from the toolbar', () => {
      inner().toggleCodeBlock();
      expect(inner().codeMode()).toBeTrue();

      inner().toggleCodeBlock();
      expect(inner().codeMode()).toBeFalse();
    });
  });

  describe('length limit', () => {
    it('clamps input to the maximum length', () => {
      type('x'.repeat(inner().MAX_LEN + 50));

      expect(inner().body().length).toBe(inner().MAX_LEN);
    });

    it('raises the limit notice when it trims', () => {
      type('x'.repeat(inner().MAX_LEN + 1));

      // Silently dropping characters would look like the keyboard stopped working.
      expect(inner().limitHit()).toBeTrue();
    });

    it('clears the notice once back under the limit', () => {
      type('x'.repeat(inner().MAX_LEN + 1));
      type('short again');

      expect(inner().limitHit()).toBeFalse();
    });

    it('accepts a body of exactly the maximum length', () => {
      type('x'.repeat(inner().MAX_LEN));

      expect(inner().body().length).toBe(inner().MAX_LEN);
      expect(inner().limitHit()).toBeFalse();
    });

    it('counts down the remaining characters', () => {
      type('hello');

      expect(inner().remaining()).toBe(inner().MAX_LEN - 5);
    });

    it('clears the notice after sending', () => {
      type('x'.repeat(inner().MAX_LEN + 1));

      inner().submit();

      expect(inner().limitHit()).toBeFalse();
    });
  });

  /**
   * The B/I/S bar is collapsed behind "Aa". Its exit control for code mode lives on that bar, so
   * entering code mode by typing ``` must reveal it — otherwise there is no way back out.
   */
  describe('formatting bar visibility', () => {
    const bar = () => fixture.nativeElement.querySelector('.composer-toolbar');

    it('is hidden until "Aa" is pressed', () => {
      expect(bar()).toBeNull();
      expect(inner().formatOpen()).toBeFalse();
    });

    it('shows and hides on "Aa"', () => {
      inner().toggleFormatBar();
      fixture.detectChanges();
      expect(bar()).not.toBeNull();

      inner().toggleFormatBar();
      fixture.detectChanges();
      expect(bar()).toBeNull();
    });

    it('reveals itself when ``` opens code mode, so its exit control is reachable', () => {
      const ta = fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
      ta.value = '```';
      ta.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      expect(inner().codeMode()).toBeTrue();
      expect(inner().formatOpen()).toBeTrue();
      expect(bar()).not.toBeNull();
    });
  });

  describe('markdown toolbar', () => {
    /** Places a selection in the textarea so the wrapping helpers have something to work on. */
    const select = (value: string, start: number, end: number) => {
      const ta = fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
      ta.value = value;
      ta.setSelectionRange(start, end);
      return ta;
    };

    it('wraps the selection in bold markers', () => {
      select('make this loud', 5, 9);

      inner().bold();

      expect(inner().body()).toBe('make **this** loud');
    });

    it('wraps the selection in italic markers', () => {
      select('make this soft', 5, 9);

      inner().italic();

      expect(inner().body()).toBe('make *this* soft');
    });

    it('inserts a placeholder when nothing is selected', () => {
      select('', 0, 0);

      inner().bold();

      // Gives the person something to type over rather than two empty markers with a caret between.
      expect(inner().body()).toBe('**text**');
    });

    it('prefixes a line for a bullet list', () => {
      select('an item', 0, 0);

      inner().bullet();

      expect(inner().body()).toBe('- an item');
    });

    it('prefixes a line for a quote', () => {
      select('quoted', 0, 0);

      inner().quote();

      expect(inner().body()).toBe('> quoted');
    });

    it('numbers each selected line in order', () => {
      const value = 'first\nsecond\nthird';
      select(value, 0, value.length);

      inner().numbered();

      // The {n} placeholder has to increment per line — a fixed "1." would produce a list that all
      // renders as 1.
      expect(inner().body()).toBe('1. first\n2. second\n3. third');
    });

    it('bullets every selected line', () => {
      const value = 'one\ntwo';
      select(value, 0, value.length);

      inner().bullet();

      expect(inner().body()).toBe('- one\n- two');
    });
  });
  describe('@mentions', () => {
    const user = (id: string, name: string) =>
      ({ id, name, email: id + '@corp.io', avatarClass: '', isGlobalAdmin: false, isDeleted: false } as DirectoryUser);
    const list = () => fixture.nativeElement.querySelectorAll('.mention-item') as NodeListOf<HTMLElement>;

    beforeEach(() => {
      fixture.componentRef.setInput('mentionCandidates', [user('u1', 'Nam Huynh'), user('u2', 'An Tran')]);
      fixture.detectChanges();
    });

    it('opens the list on @ and filters it as you type', () => {
      type('hi @an');
      expect(Array.from(list()).map(li => li.textContent ?? '')).toEqual([jasmine.stringContaining('An Tran')]);
    });

    it('Enter picks the highlighted user instead of sending', () => {
      type('hi @an');

      const event = press('Enter');

      // Sending here would post "hi @an" and mention nobody.
      expect(sent.length).toBe(0);
      expect(event.defaultPrevented).toBeTrue();
      expect(inner().body()).toBe('hi @An Tran ');
      expect(list().length).toBe(0);
    });

    it('arrow keys move the highlight', () => {
      type('@');
      press('ArrowDown');
      press('Enter');
      expect(inner().body()).toBe('@An Tran ');
    });

    it('sends the ids of the people mentioned', () => {
      type('ping @nam');
      press('Enter');                       // picks Nam Huynh
      type(inner().body() + 'please review');
      press('Enter');                       // list closed → sends

      expect(sent.length).toBe(1);
      expect(sent[0].mentionedUserIds).toEqual(['u1']);
    });

    it('a mention whose name was deleted is not sent', () => {
      type('@nam');
      press('Enter');
      type('never mind');                   // the @Nam Huynh text is gone

      inner().submit();

      expect(sent[0].mentionedUserIds).toEqual([]);
    });

    it('Escape closes the list without touching the text', () => {
      type('hi @an');
      press('Escape');
      expect(list().length).toBe(0);
      expect(inner().body()).toBe('hi @an');
    });

    it('does not open inside a code block', () => {
      type('```');                          // enters code mode
      type('@an');
      expect(list().length).toBe(0);
    });
  });

  describe('drafts (CF-17)', () => {
    const setChannel = (id: string) => {
      fixture.componentRef.setInput('channelId', id);
      fixture.detectChanges();
    };

    it('persists the draft while typing and restores it on return', () => {
      setChannel('c1');
      type('half a thought');

      // Leave to another channel, then come back.
      setChannel('c2');
      expect(inner().body()).toBe('');     // c2 has no draft
      setChannel('c1');

      expect(inner().body()).toBe('half a thought');
    });

    it('keeps drafts separate per channel', () => {
      setChannel('c1');
      type('for one');
      setChannel('c2');
      type('for two');

      setChannel('c1');
      expect(inner().body()).toBe('for one');
      setChannel('c2');
      expect(inner().body()).toBe('for two');
    });

    it('clears the draft after sending', () => {
      setChannel('c1');
      type('ready to send');
      inner().submit();

      expect(sent.length).toBe(1);
      setChannel('c2');
      setChannel('c1');
      expect(inner().body()).toBe('');     // the sent draft is gone, not restored
    });
  });
});

import { of, Subject, throwError } from 'rxjs';
import { AttachmentKind } from '../../models/message.model';
import { FileService } from '../../services/file.service';

/**
 * Covers composer attachments (CF-5): picking a file uploads it, send carries the finished attachment
 * metadata (not the still-uploading ones), and an image-only message can be sent with no text.
 */
describe('MessageInputComponent — attachments', () => {
  let fixture: ComponentFixture<MessageInputComponent>;
  let component: MessageInputComponent;
  let files: jasmine.SpyObj<FileService>;
  let sent: ComposerSubmit[];

  const inner = () => component as unknown as {
    body: { set(v: string): void };
    attachments: () => { localId: string; status: string }[];
    onFilesPicked(e: Event): void;
    canSend(): boolean;
    submit(): void;
  };

  const pick = (...f: File[]) => {
    const input = { files: f, value: '' } as unknown as HTMLInputElement;
    inner().onFilesPicked({ target: input } as unknown as Event);
    fixture.detectChanges();
  };

  beforeEach(async () => {
    localStorage.clear();
    files = jasmine.createSpyObj<FileService>('FileService', ['upload', 'getDownloadUrl']);
    await TestBed.configureTestingModule({
      imports: [MessageInputComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        // PresenceService (via the @mention list) resolves apiBaseUrl at construction.
        { provide: ConfigService, useValue: { apiBaseUrl: '', hubUrl: '', dashboardUrl: '' } },
        { provide: FileService, useValue: files },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MessageInputComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('channelId', 'c1');
    fixture.componentRef.setInput('workspaceId', 'w1');
    sent = [];
    component.send.subscribe(v => sent.push(v));
    fixture.detectChanges();
  });

  afterEach(() => localStorage.clear());

  it('uploads a picked file and marks it done', () => {
    files.upload.and.returnValue(of('file-1'));
    pick(new File(['x'], 'pic.png', { type: 'image/png' }));

    // The fourth argument is the progress callback that drives the per-attachment percentage.
    expect(files.upload).toHaveBeenCalledWith(jasmine.any(File), 'w1', 'c1', jasmine.any(Function));
    expect(inner().attachments().length).toBe(1);
    expect(inner().attachments()[0].status).toBe('done');
  });

  it('can send an image with no text, carrying the attachment metadata', () => {
    files.upload.and.returnValue(of('file-1'));
    pick(new File(['x'], 'pic.png', { type: 'image/png' }));

    expect(inner().canSend()).toBeTrue();
    inner().submit();

    expect(sent.length).toBe(1);
    expect(sent[0].body).toBe('');
    expect(sent[0].attachments).toEqual([jasmine.objectContaining({
      fileId: 'file-1', kind: AttachmentKind.Image, name: 'pic.png', mime: 'image/png',
    })]);
  });

  it('cannot send while an upload is still in flight', () => {
    files.upload.and.returnValue(new Subject<string>()); // never emits
    pick(new File(['x'], 'big.zip', { type: 'application/zip' }));
    expect(inner().attachments()[0].status).toBe('uploading');
    expect(inner().canSend()).toBeFalse();
  });

  it('marks an attachment as errored when the upload fails', () => {
    files.upload.and.returnValue(throwError(() => new Error('boom')));
    pick(new File(['x'], 'pic.png', { type: 'image/png' }));
    expect(inner().attachments()[0].status).toBe('error');
  });
});
