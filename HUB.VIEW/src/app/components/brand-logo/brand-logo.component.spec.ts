import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BrandLogoComponent } from './brand-logo.component';

describe('BrandLogoComponent', () => {
  let fixture: ComponentFixture<BrandLogoComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [BrandLogoComponent] }).compileComponents();
    fixture = TestBed.createComponent(BrandLogoComponent);
  });

  function svg(): SVGElement {
    return fixture.nativeElement.querySelector('svg');
  }

  it('renders at the requested size', () => {
    fixture.componentRef.setInput('size', 40);
    fixture.detectChanges();

    expect(svg().getAttribute('width')).toBe('40');
    expect(svg().getAttribute('height')).toBe('40');
  });

  it('draws the Epoch ring and Team\'s two-dot hand', () => {
    fixture.detectChanges();

    expect(svg().querySelectorAll('path').length).toBe(2);
    expect(svg().querySelector('.eh-logo__ring')).not.toBeNull();
    expect(svg().querySelector('.eh-logo__hand')).not.toBeNull();
  });

  it('names the product for screen readers: in the rail it stands alone', () => {
    fixture.detectChanges();

    expect(svg().getAttribute('role')).toBe('img');
    expect(svg().getAttribute('aria-label')).toBe('Epoch Team');
  });

  it('takes the dark-surface variant only when asked', () => {
    fixture.detectChanges();
    expect(svg().classList).not.toContain('eh-logo--on-dark');

    fixture.componentRef.setInput('onDark', true);
    fixture.detectChanges();
    expect(svg().classList).toContain('eh-logo--on-dark');
  });
});
