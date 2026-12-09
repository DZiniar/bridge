---
slug: analytics-handbook
title: Analytics handbook
description: Commerce schema, useful query patterns, and rules for turning rows into charts.
---

# Analytics handbook

The commerce database is a compact order book for a fictional direct-to-consumer
store. It has four tables:

- customers: id, name, email, country, segment, created_at.
- products: id, sku, name, category, price_cents, active.
- orders: id, customer_id, order_date, status, channel, total_cents.
- order_items: id, order_id, product_id, quantity, unit_price_cents.

All money is stored as integer cents. Divide by 100 only when presenting a
number. Dates are ISO 8601 calendar dates in UTC, such as 2026-01-14.

## Query patterns

Revenue is the sum of total_cents for paid orders. Do not count pending,
refunded or cancelled orders as revenue.

~~~sql
SELECT substr(order_date, 1, 7) AS month, SUM(total_cents) / 100.0 AS revenue
FROM orders
WHERE status = 'paid'
GROUP BY month
ORDER BY month
~~~

Average order value uses the same filter:

~~~sql
SELECT ROUND(AVG(total_cents) / 100.0, 2) AS average_order_value
FROM orders
WHERE status = 'paid'
~~~

Segment performance joins customers to orders:

~~~sql
SELECT c.segment,
       COUNT(*) AS paid_orders,
       ROUND(SUM(o.total_cents) / 100.0, 2) AS revenue
FROM orders o
JOIN customers c ON c.id = o.customer_id
WHERE o.status = 'paid'
GROUP BY c.segment
ORDER BY revenue DESC
~~~

Top products need order_items and products. Quantity and revenue answer
different questions, so label the chart accordingly.

~~~sql
SELECT p.name, SUM(oi.quantity) AS units
FROM order_items oi
JOIN products p ON p.id = oi.product_id
GROUP BY p.id
ORDER BY units DESC
LIMIT 5
~~~

## Charts

render_chart accepts a title, a unit, an optional kind ("bar" or "line") and
one to twenty-four points. Each point has a short label and a numeric value.
Negative values are allowed; the renderer keeps zero on the baseline.

Use a bar chart for comparisons between categories. Use a line chart only when
the labels form an ordered series, such as months. Put the unit in the spec,
not in every label. Keep labels under twenty characters where possible.

The returned SVG is self-contained, has a title and description for screen
readers, and uses the system font stack. It is safe to inline in HTML because
all text is XML-escaped.

## Limits

Queries are capped at fifty rows. Aggregate before returning detail when a
client needs a summary. There is no write access and no cross-database join.
