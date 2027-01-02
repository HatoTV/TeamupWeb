import { TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { testProviders } from '../../testing/test-providers';
import { TftCatalog, TftDataService } from '../tft/tft-data.service';
import { TFT_GUIDE } from './tft-guide.data';
import { TFTGameComponent } from './tftgame.component';

const catalog = (set: number) => new TftCatalog({ set, mutator: `TFTSet${set}`, version: '', generatedAt: '', champions: [], traits: [], items: [] });

describe('TFT guide and the current set', () => {
  async function render(set: number): Promise<HTMLElement> {
    TestBed.configureTestingModule({ providers: [...testProviders, { provide: TftDataService, useValue: { catalog: () => Promise.resolve(catalog(set)) } }] });
    const fixture = TestBed.createComponent(TFTGameComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('says its figures are checked and shows the fight example on its own set', async () => {
    const el = await render(TFT_GUIDE.set);
    expect(el.querySelector('.hero__status')?.textContent).toContain('TFTGUIDE.STATUS.OK');
    expect(el.querySelector('.example')).not.toBeNull();
  });

  it('says an update is in progress and hides the set-specific blocks after a set change', async () => {
    const el = await render(TFT_GUIDE.set + 1);
    expect(el.querySelector('.hero__status')?.textContent).toContain('TFTGUIDE.STATUS.OLD');
    expect(el.querySelector('.example')).toBeNull();
    expect(el.querySelector('a.more')).toBeNull();
  });
});
