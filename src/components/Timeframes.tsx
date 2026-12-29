import { DEFAULT_FAV_INTERVALS, INTERVALS, INTERVAL_GROUPS, intervalName, type Interval } from '../hl/api';
import { usePersistent } from './ChartTools';
import { Icon } from './Icons';
import { Popover } from './Popover';

/**
 * Timeframe buttons: the favourites, plus a menu with every Hyperliquid interval where a star
 * pins or unpins one. A picked interval that isn't a favourite still gets its own button.
 */
export function IntervalPicker({ interval, onInterval }: { interval: Interval; onInterval: (i: Interval) => void }) {
  const [favRaw, setFav] = usePersistent<Interval[]>('hs.favIntervals', DEFAULT_FAV_INTERVALS);
  // Keep the saved list to real intervals, in their natural order.
  const fav = INTERVALS.filter((i) => favRaw.includes(i));
  const shown = fav.includes(interval) ? fav : INTERVALS.filter((i) => fav.includes(i) || i === interval);
  const toggleFav = (i: Interval) => setFav(fav.includes(i) ? fav.filter((x) => x !== i) : [...fav, i]);
  return (
    <div className="intervals">
      {shown.map((i) => (
        <button key={i} className={i === interval ? 'on' : ''} onClick={() => onInterval(i)} title={intervalName(i)}>
          {i}
        </button>
      ))}
      <Popover className="tf-more" align="right" title="All timeframes" label={<Icon name="chevron" size={14} />}>
        {(close) => (
          <div className="menu-body tf-menu">
            {INTERVAL_GROUPS.map((g) => (
              <div key={g.label}>
                <div className="menu-label">{g.label}</div>
                {g.list.map((i) => (
                  <div key={i} className={`tf-row${i === interval ? ' on' : ''}`}>
                    <button
                      className="tf-pick"
                      onClick={() => {
                        onInterval(i);
                        close();
                      }}
                    >
                      {intervalName(i)}
                    </button>
                    <button
                      className={`tf-star${fav.includes(i) ? ' on' : ''}`}
                      onClick={() => toggleFav(i)}
                      title={fav.includes(i) ? 'Remove from the toolbar' : 'Add to the toolbar'}
                      aria-label={`${fav.includes(i) ? 'Unpin' : 'Pin'} ${intervalName(i)}`}
                    >
                      {fav.includes(i) ? '★' : '☆'}
                    </button>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </Popover>
    </div>
  );
}
