import { TestBed } from '@angular/core/testing';
import { ConfigService } from '../core/services/config.service';
import { ShellLayoutComponent } from './shell-layout.component';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';

describe('ShellLayoutComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ShellLayoutComponent],
      providers: [
        // PresenceService reads apiBaseUrl at construction; without a stub the real
        // ConfigService has no loaded config and the component dies before any assertion.
        { provide: ConfigService, useValue: { apiBaseUrl: '', hubUrl: '', dashboardUrl: '' } },
provideRouter([]), provideHttpClient()],
    }).compileComponents();
  });

  it('should create', () => {
    const fixture = TestBed.createComponent(ShellLayoutComponent);
    expect(fixture.componentInstance).toBeTruthy();
  });
});
