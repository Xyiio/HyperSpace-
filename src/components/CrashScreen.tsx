import { Component, type ReactNode } from 'react';

/** Shown instead of a blank page if something throws while drawing. Positions and orders live on Hyperliquid, so say where to manage them. */
export class CrashScreen extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  private withoutIndicators = () => {
    localStorage.removeItem('hs.indicators');
    location.hash = '#/trade/BTC';
    location.reload();
  };
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="panel-empty" role="alert">
        <h2>HyperSpace hit a problem</h2>
        <p>
          Your positions and orders are safe on Hyperliquid. If you need to act on them now, use{' '}
          <a href="https://app.hyperliquid.xyz" target="_blank" rel="noreferrer">
            Hyperliquid's own app
          </a>
          .
        </p>
        <p>
          <button className="primary" onClick={() => location.reload()}>
            Reload
          </button>{' '}
          <button onClick={this.withoutIndicators}>Reload with chart indicators reset</button>
        </p>
        <p className="muted small">{this.state.error.message}</p>
      </div>
    );
  }
}
