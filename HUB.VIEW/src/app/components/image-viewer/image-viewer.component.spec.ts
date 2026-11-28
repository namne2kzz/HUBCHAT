import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ImageViewerComponent } from './image-viewer.component';
import { ImageViewerService } from '../../core/services/image-viewer.service';
import { ConfigService } from '../../core/services/config.service';
import { AttachmentDto, AttachmentKind } from '../../models/message.model';

/**
 * The viewer covers the whole app, so a stuck one traps the user with no way back to the
 * conversation. Closing, and returning focus to the thumbnail, are the parts worth guarding.
 */
describe('ImageViewerComponent', () => {
  let fixture: ComponentFixture<ImageViewerComponent>;
  let viewer: ImageViewerService;

  const image = (id: string): AttachmentDto => ({
    id, kind: AttachmentKind.Image, url: `file-${id}`, name: `${id}.png`,
    size: 1024, mime: 'image/png', width: 800, height: 600,
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ImageViewerComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        // The viewer resolves attachment URLs through FileService, which reads apiBaseUrl.
        { provide: ConfigService, useValue: { apiBaseUrl: '', hubUrl: '', dashboardUrl: '' } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ImageViewerComponent);
    viewer = TestBed.inject(ImageViewerService);
    fixture.detectChanges();
  });

  const backdrop = () => fixture.nativeElement.querySelector('.iv-backdrop');

  it('renders nothing while closed', () => {
    expect(backdrop()).toBeNull();
  });

  it('renders once an image is opened', () => {
    viewer.open([image('a')], 0);
    fixture.detectChanges();
    expect(backdrop()).not.toBeNull();
  });

  it('closes on Escape', () => {
    viewer.open([image('a')], 0);
    fixture.detectChanges();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();

    expect(viewer.state()).toBeNull();
    expect(backdrop()).toBeNull();
  });

  it('returns focus to whatever opened it', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);

    viewer.open([image('a')], 0, opener);
    fixture.detectChanges();
    viewer.close();

    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('pages with the arrow keys', () => {
    viewer.open([image('a'), image('b'), image('c')], 0);
    fixture.detectChanges();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(viewer.state()?.index).toBe(1);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    expect(viewer.state()?.index).toBe(0);
  });

  it('stops at the ends rather than wrapping', () => {
    viewer.open([image('a'), image('b')], 0);
    fixture.detectChanges();

    // Going back from the first would otherwise land on the last, which reads as a jump.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    expect(viewer.state()?.index).toBe(0);

    viewer.step(1);
    viewer.step(1);
    expect(viewer.state()?.index).toBe(1);
  });

  it('ignores arrow keys when closed, so it does not fight the page behind it', () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(viewer.state()).toBeNull();
  });

  it('shows the counter only when the message carries several images', () => {
    viewer.open([image('a')], 0);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.iv-count')).toBeNull();

    viewer.open([image('a'), image('b')], 0);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.iv-count')?.textContent).toContain('1 / 2');
  });
});

/** The service is the whole state machine, so it is worth checking on its own. */
describe('ImageViewerService', () => {
  let svc: ImageViewerService;

  const image = (id: string): AttachmentDto => ({
    id, kind: AttachmentKind.Image, url: `file-${id}`, name: `${id}.png`,
    size: 1, mime: 'image/png', width: null, height: null,
  });

  beforeEach(() => {
    TestBed.configureTestingModule({});
    svc = TestBed.inject(ImageViewerService);
  });

  it('refuses to open on an empty set', () => {
    svc.open([], 0);
    expect(svc.state()).toBeNull();
  });

  it('clamps an out-of-range index instead of showing a blank frame', () => {
    svc.open([image('a'), image('b')], 9);
    expect(svc.state()?.index).toBe(1);
  });
});
