import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { signal } from '@angular/core';
import { CreateChannelDialogComponent } from './create-channel-dialog.component';
import { ChannelService } from '../../services/channel.service';
import { DirectoryService } from '../../services/directory.service';
import {
  ChannelDto, ChannelMemberDto, ChannelType, CreateChannelRequest,
} from '../../models/channel.model';
import { DirectoryUser } from '../../models/directory.model';

/**
 * Covers the two-step create flow: what step 1 validates before it will advance, that step 2 is
 * optional, and what happens to the channel when adding a member fails.
 *
 * The loading flag matters more than it looks — it is what stops a second click firing a second
 * create while the first is still running, which would leave two identically named channels.
 */
describe('CreateChannelDialogComponent', () => {
  let fixture: ComponentFixture<CreateChannelDialogComponent>;
  let component: CreateChannelDialogComponent;
  let channels: jasmine.SpyObj<ChannelService>;
  let directory: jasmine.SpyObj<DirectoryService>;
  let created: ChannelDto[];
  let closed: number;

  const WORKSPACE = 'ws-1';

  const channel = (over: Partial<ChannelDto> = {}): ChannelDto => ({
    id: 'c1', workspaceId: WORKSPACE, name: 'general', slug: 'general', type: ChannelType.Public,
    topic: '', isPrivate: false, isArchived: false, memberCount: 1,
    createdAt: new Date().toISOString(), linkType: null, linkExternalKey: null, linkUrl: '',
    isMember: true, otherUserId: null, myRole: null, ...over,
  } as ChannelDto);

  const user = (id: string, name: string): DirectoryUser => ({
    id, name, email: `${name.toLowerCase()}@dashboard.local`,
    avatarClass: 'bg-blue-600', avatarUrl: null, isGlobalAdmin: false, isDeleted: false,
  });

  /** Reaches the protected members the template binds to. */
  const inner = () => component as unknown as {
    step: { (): 1 | 2; set(v: 1 | 2): void };
    name: { (): string; set(v: string): void };
    topic: { (): string; set(v: string): void };
    type: { (): ChannelType; set(v: ChannelType): void };
    query: { (): string; set(v: string): void };
    selected: () => DirectoryUser[];
    loading: () => boolean;
    error: () => string | null;
    remaining: () => number;
    duplicate: () => boolean;
    nameValid: () => boolean;
    candidates: () => DirectoryUser[];
    onNameInput(raw: string): void;
    onNameBlur(): void;
    setType(t: ChannelType): void;
    next(): void;
    back(): void;
    pick(u: DirectoryUser): void;
    unpick(id: string): void;
    isSelected(id: string): boolean;
    submit(): void;
    onBackdrop(e: MouseEvent): void;
  };

  /** The request body of the most recent create call. */
  const lastRequest = () => channels.create.calls.mostRecent().args[0] as CreateChannelRequest;

  beforeEach(async () => {
    channels = jasmine.createSpyObj<ChannelService>(
      'ChannelService', ['create', 'addMember'], { channelsCache: signal<ChannelDto[] | null>([]) });
    channels.create.and.returnValue(of(channel()));
    channels.addMember.and.returnValue(of({} as ChannelMemberDto));

    directory = jasmine.createSpyObj<DirectoryService>('DirectoryService', ['listWorkspaceMembers']);
    directory.listWorkspaceMembers.and.returnValue(of([user('u1', 'Ann'), user('u2', 'Bob')]));

    await TestBed.configureTestingModule({
      imports: [CreateChannelDialogComponent],
      providers: [
        { provide: ChannelService, useValue: channels },
        { provide: DirectoryService, useValue: directory },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CreateChannelDialogComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('workspaceId', WORKSPACE);

    created = [];
    closed = 0;
    component.created.subscribe(c => created.push(c));
    component.closed.subscribe(() => closed++);

    fixture.detectChanges();
  });

  it('should create', () => expect(component).toBeTruthy());

  describe('name normalising (spec note 1)', () => {
    it('KEEPS the separator while typing, so words do not merge', () => {
      // Regression (BUG-007): trimming the trailing hyphen on every keystroke made "Thiết kế V1"
      // typed character by character collapse to "thietkev1".
      const typed = 'Thiết kế V1';
      for (let i = 1; i <= typed.length; i++) inner().onNameInput(typed.slice(0, i));

      inner().onNameBlur();

      expect(inner().name()).toBe('thiet-ke-v1');
    });

    it('lowercases and hyphenates as it is typed', () => {
      inner().onNameInput('Release V1');

      expect(inner().name()).toBe('release-v1');
    });

    it('counts the characters still available', () => {
      expect(inner().remaining()).toBe(100);

      inner().onNameInput('release');

      expect(inner().remaining()).toBe(93);
    });
  });

  describe('duplicate names (spec note 1)', () => {
    it('flags a name already used in this hub', () => {
      (channels.channelsCache as unknown as ReturnType<typeof signal<ChannelDto[] | null>>)
        .set([channel({ name: 'release-v1' })]);

      inner().onNameInput('release-v1');

      expect(inner().duplicate()).toBeTrue();
      expect(inner().nameValid()).toBeFalse();
    });

    it('ignores a same-named channel in a different hub', () => {
      (channels.channelsCache as unknown as ReturnType<typeof signal<ChannelDto[] | null>>)
        .set([channel({ name: 'release-v1', workspaceId: 'other-ws' })]);

      inner().onNameInput('release-v1');

      expect(inner().duplicate()).toBeFalse();
    });

    it('refuses to advance on a duplicate', () => {
      (channels.channelsCache as unknown as ReturnType<typeof signal<ChannelDto[] | null>>)
        .set([channel({ name: 'release-v1' })]);
      inner().onNameInput('release-v1');

      inner().next();

      expect(inner().step()).toBe(1);
      expect(inner().error()).toContain('already exists');
    });
  });

  describe('step navigation', () => {
    it('refuses to advance without a name', () => {
      inner().next();

      expect(inner().step()).toBe(1);
      expect(inner().error()).toContain('required');
    });

    it('advances to the member step and loads people', () => {
      inner().onNameInput('release-v1');

      inner().next();

      expect(inner().step()).toBe(2);
      expect(directory.listWorkspaceMembers).toHaveBeenCalledWith(WORKSPACE);
      expect(inner().candidates().length).toBe(2);
    });

    it('keeps what was typed when going back', () => {
      inner().onNameInput('release-v1');
      inner().topic.set('Ship it');
      inner().setType(ChannelType.Private);
      inner().next();

      inner().back();

      expect(inner().step()).toBe(1);
      expect(inner().name()).toBe('release-v1');
      expect(inner().topic()).toBe('Ship it');
      expect(inner().type()).toBe(ChannelType.Private);
    });

    it('loads the people list only once', () => {
      inner().onNameInput('release-v1');
      inner().next();
      inner().back();

      inner().next();

      expect(directory.listWorkspaceMembers).toHaveBeenCalledTimes(1);
    });
  });

  describe('picking people', () => {
    beforeEach(() => {
      inner().onNameInput('release-v1');
      inner().next();
    });

    it('adds and removes a pick', () => {
      inner().pick(user('u1', 'Ann'));
      expect(inner().isSelected('u1')).toBeTrue();

      inner().unpick('u1');

      expect(inner().selected()).toEqual([]);
    });

    it('clears the search after a pick, so the next name can be typed', () => {
      inner().query.set('an');

      inner().pick(user('u1', 'Ann'));

      expect(inner().query()).toBe('');
    });

    it('does not add the same person twice', () => {
      inner().pick(user('u1', 'Ann'));
      inner().pick(user('u1', 'Ann'));

      expect(inner().selected().length).toBe(1);
    });

    it('filters candidates by name or email', () => {
      inner().query.set('bob');

      expect(inner().candidates().map(u => u.id)).toEqual(['u2']);
    });
  });

  describe('creating', () => {
    it('creates with no members when step 2 is skipped (spec note 3)', () => {
      inner().onNameInput('release-v1');
      inner().next();

      inner().submit();

      expect(lastRequest().name).toBe('release-v1');
      expect(channels.addMember).not.toHaveBeenCalled();
      expect(created.length).toBe(1);
    });

    it('sends the chosen visibility and topic', () => {
      inner().onNameInput('secret');
      inner().topic.set('  Hush  ');
      inner().setType(ChannelType.Private);
      inner().next();

      inner().submit();

      expect(lastRequest().type).toBe(ChannelType.Private);
      expect(lastRequest().topic).toBe('Hush');
    });

    it('omits an empty topic rather than sending a blank string', () => {
      inner().onNameInput('release-v1');
      inner().topic.set('   ');
      inner().next();

      inner().submit();

      expect(lastRequest().topic).toBeUndefined();
    });

    it('adds every picked member after the channel exists', () => {
      inner().onNameInput('release-v1');
      inner().next();
      inner().pick(user('u1', 'Ann'));
      inner().pick(user('u2', 'Bob'));

      inner().submit();

      expect(channels.addMember).toHaveBeenCalledTimes(2);
      expect(created.length).toBe(1);
    });

    it('reports who could not be added without losing the channel', () => {
      // The channel exists by this point; discarding it over a failed invite would be worse than
      // saying who was missed.
      channels.addMember.and.returnValues(of({} as ChannelMemberDto), throwError(() => new Error('nope')));
      inner().onNameInput('release-v1');
      inner().next();
      inner().pick(user('u1', 'Ann'));
      inner().pick(user('u2', 'Bob'));

      inner().submit();

      expect(inner().error()).toContain('Bob');
      expect(inner().loading()).toBeFalse();
    });
  });

  describe('on create failure', () => {
    beforeEach(() => {
      channels.create.and.returnValue(throwError(() => new Error('boom')));
      inner().onNameInput('release-v1');
      inner().next();
    });

    it('shows an error message', () => {
      inner().submit();

      expect(inner().error()).toBeTruthy();
    });

    it('stops loading so the person can retry', () => {
      // A stuck loading flag would leave the submit button disabled forever with no way out but a
      // reload.
      inner().submit();

      expect(inner().loading()).toBeFalse();
    });

    it('does not emit a created channel', () => {
      inner().submit();

      expect(created).toEqual([]);
    });
  });

  describe('closing', () => {
    it('closes when the backdrop itself is clicked', () => {
      const backdrop = document.createElement('div');
      backdrop.classList.add('dialog-backdrop');

      inner().onBackdrop({ target: backdrop } as unknown as MouseEvent);

      expect(closed).toBe(1);
    });

    it('stays open when a click lands inside the dialog', () => {
      // Clicking a field or a button bubbles up to the backdrop handler; only a click on the
      // backdrop element itself means "dismiss".
      const field = document.createElement('input');

      inner().onBackdrop({ target: field } as unknown as MouseEvent);

      expect(closed).toBe(0);
    });
  });
});
