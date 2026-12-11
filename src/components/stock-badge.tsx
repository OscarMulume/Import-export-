export function StockBadge({ stock }: { stock: number }) {
  if (stock <= 0) {
    return <span className="badge shrink-0 bg-danger/10 text-danger">Rupture de stock</span>;
  }
  if (stock <= 3) {
    return (
      <span className="badge shrink-0 bg-warning/10 text-warning">
        Plus que {stock}
      </span>
    );
  }
  return <span className="badge shrink-0 bg-success/15 text-success">En stock</span>;
}
