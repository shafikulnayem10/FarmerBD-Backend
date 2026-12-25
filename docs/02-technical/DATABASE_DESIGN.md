# Database design

Generated from the migrated schema and checked again on 2026-12-25 against PostgreSQL 16.16 with all five migrations
(`InitialSchema`, `SeedReferenceData`, `AddUserTokenVersion`, `AddStripePaymentMethod`, `AddIntegrityConstraints`).
Source of truth: `src/database/migrations/`. Check a live database against the code with `npm run db:verify`.

- **31 tables** (30 domain tables + TypeORM `migrations`), **47 foreign keys**, **93 indexes**, **32 enum types**.
- Primary keys are UUID v4 (`uuid-ossp`). Money is `numeric(12,2)` BDT; quantities `numeric(12,3)`. Times are `timestamptz` (UTC; reports group by Asia/Dhaka).
- `synchronize` is always off. Schema changes only through migrations.

Diagram: [ER_DIAGRAM.md](ER_DIAGRAM.md) (Mermaid source `docs/diagrams/DATABASE_ERD.mmd`).

## Integrity rules enforced by the database

| Rule | How |
|---|---|
| Stock never negative; price > 0 | `CHECK (available_quantity >= 0)`, `CHECK (price_per_unit > 0)` on products |
| Cart quantity is positive | `CHK_cart_items_quantity`: `CHECK (quantity > 0)` |
| Order line adds up | `CHK_order_items_line_total_matches`: `line_total` is within 0.01 of `unit_price * quantity` |
| Delivery fare never negative | `CHK_deliveries_fare_amount`: `CHECK (fare_amount >= 0)` |
| One default address per buyer | partial unique index `UQ_delivery_addresses_default` |
| Only one delivery settings row | unique index `UQ_delivery_settings_single_row` |
| Order money adds up | `CHECK (total_amount = subtotal + delivery_fee)`; checkout groups `grand_total = items_total + delivery_total` |
| One active delivery per order (history kept) | partial unique index `UQ_deliveries_active_order` on ASSIGNED/PICKED_UP/IN_TRANSIT |
| One payment per transaction id | `UNIQUE (tran_id)` on payment_transactions |
| A payment belongs to exactly one purpose | `CHECK` (ORDER_CHECKOUT has checkout_group_id, SUBSCRIPTION has farmer_subscription_id) |
| One pending subscription purchase per farmer | partial unique index `UQ_farmer_subscriptions_one_pending` |
| One review per order item | `UNIQUE (order_item_id)` on reviews; rating 1-5 `CHECK` |
| One open report per buyer per product | partial unique index `UQ_product_reports_open` |
| One primary image per product | partial unique index `UQ_product_images_primary` |
| Unique email, phone, vehicle number, licence | `UNIQUE` constraints |
| Session invalidation counter never negative | `CHECK (token_version >= 0)` |
| Ordered products / users with orders cannot be deleted | `ON DELETE RESTRICT` foreign keys (soft delete via `deleted_at` instead) |

Verified by `test/integration/database.int-spec.ts`.

## Identity and profiles

### `users`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| full_name | character varying | no |  |
| email | character varying | no |  |
| phone | character varying | no |  |
| password_hash | character varying | no |  |
| role | users_role_enum | no |  |
| status | users_status_enum | no | 'ACTIVE'::users_status_enum |
| created_at | timestamp with time zone | no | now() |
| updated_at | timestamp with time zone | no | now() |
| token_version | integer | no | 0 |

Indexes: `PK_a3ffb1c0c8416b9fc6f907b7433`; `UQ_97672ac88f789774dd47f7c8be3`; `UQ_a000cca60bcf04454e727699490`

### `farmer_profiles`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| user_id | uuid | no | → `users` (on delete cascade) |
| farm_name | character varying | yes |  |
| division | character varying | yes |  |
| district | character varying | yes |  |
| upazila | character varying | yes |  |
| address_line | character varying | yes |  |
| farm_size_acres | numeric | yes |  |
| primary_crops | ARRAY | no | ARRAY[]::text[] |
| bio | text | yes |  |
| profile_image_url | character varying | yes |  |
| profile_image_key | character varying | yes |  |
| verification_status | farmer_profiles_verification_status_enum | no | 'PENDING'::farmer_profiles_verification_status_enum |
| created_at | timestamp with time zone | no | now() |
| updated_at | timestamp with time zone | no | now() |

Indexes: `IDX_farmer_profiles_district`; `PK_4718a4781e7bd8b1f701b9a3cc1`; `UQ_77f5f5145225ffcaa3583fb0ee1`

### `buyer_profiles`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| user_id | uuid | no | → `users` (on delete cascade) |
| buyer_type | buyer_profiles_buyer_type_enum | no | 'INDIVIDUAL'::buyer_profiles_buyer_type_enum |
| business_name | character varying | yes |  |
| created_at | timestamp with time zone | no | now() |
| updated_at | timestamp with time zone | no | now() |

Indexes: `PK_6e8158bfa9ea36f4a16df9c1f41`; `UQ_8ef06dd95facdc3db875b449baf`

### `delivery_addresses`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| buyer_id | uuid | no | → `buyer_profiles` (on delete cascade) |
| label | character varying | no |  |
| recipient_name | character varying | no |  |
| phone | character varying | no |  |
| division | character varying | no |  |
| district | character varying | no |  |
| upazila | character varying | no |  |
| address_line | character varying | no |  |
| is_default | boolean | no | false |
| created_at | timestamp with time zone | no | now() |
| updated_at | timestamp with time zone | no | now() |

Indexes: `IDX_3eef66229a7784a958a9437837`; `PK_138238d6ec62ef07449c2a8fb11`; `UQ_delivery_addresses_default`

### `transporter_profiles`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| user_id | uuid | no | → `users` (on delete cascade) |
| vehicle_type | transporter_profiles_vehicle_type_enum | no |  |
| vehicle_number | character varying | no |  |
| capacity_kg | numeric | no |  |
| license_number | character varying | no |  |
| base_district | character varying | no |  |
| service_districts | ARRAY | no | ARRAY[]::text[] |
| availability | transporter_profiles_availability_enum | no | 'AVAILABLE'::transporter_profiles_availability_enum |
| verification_status | transporter_profiles_verification_status_enum | no | 'PENDING'::transporter_profiles_verification_status_enum |
| rejection_reason | text | yes |  |
| verified_by | uuid | yes | → `users` (on delete set null) |
| verified_at | timestamp with time zone | yes |  |
| created_at | timestamp with time zone | no | now() |
| updated_at | timestamp with time zone | no | now() |

Indexes: `PK_6b77442818671775ed2bd9db2d2`; `UQ_1178bf480b238a749705edaf8b4`; `UQ_8ba1d6f30a1a002e0488163034c`; `UQ_c917ab9035a099cf0c675dda87c`

## Catalog

### `categories`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| name | character varying | no |  |
| slug | character varying | no |  |
| is_active | boolean | no | true |
| created_at | timestamp with time zone | no | now() |

Indexes: `PK_24dbc6126a28ff948da33e97d3b`; `UQ_420d9f679d41281f282f5bc7d09`; `UQ_8b0be371d28245da6e4f4b61878`

### `products`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| farmer_id | uuid | no | → `farmer_profiles` (on delete restrict) |
| category_id | uuid | no | → `categories` (on delete restrict) |
| name | character varying | no |  |
| description | text | yes |  |
| unit | products_unit_enum | no |  |
| price_per_unit | numeric | no |  |
| available_quantity | numeric | no |  |
| min_order_quantity | numeric | no | '1'::numeric |
| low_stock_threshold | numeric | yes |  |
| harvest_date | date | yes |  |
| available_from | date | yes |  |
| status | products_status_enum | no | 'DRAFT'::products_status_enum |
| moderation_status | products_moderation_status_enum | no | 'VISIBLE'::products_moderation_status_enum |
| moderation_reason | text | yes |  |
| moderated_by | uuid | yes | → `users` (on delete set null) |
| moderated_at | timestamp with time zone | yes |  |
| rating_avg | numeric | no | '0'::numeric |
| rating_count | integer | no | 0 |
| deleted_at | timestamp with time zone | yes |  |
| created_at | timestamp with time zone | no | now() |
| updated_at | timestamp with time zone | no | now() |

Indexes: `IDX_products_category_status_price`; `IDX_products_farmer_status`; `IDX_products_public_catalog`; `PK_0806c755e0aca124e67c0cf6d7d`

### `product_images`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| product_id | uuid | no | → `products` (on delete cascade) |
| url | character varying | no |  |
| storage_key | character varying | no |  |
| width | integer | yes |  |
| height | integer | yes |  |
| bytes | integer | yes |  |
| sort_order | smallint | no | '0'::smallint |
| is_primary | boolean | no | false |
| created_at | timestamp with time zone | no | now() |

Indexes: `IDX_product_images_product_sort`; `PK_1974264ea7265989af8392f63a1`; `UQ_product_images_primary`

### `stock_adjustments`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| product_id | uuid | no | → `products` (on delete cascade) |
| changed_by | uuid | yes | → `users` (on delete set null) |
| old_quantity | numeric | no |  |
| new_quantity | numeric | no |  |
| reason | stock_adjustments_reason_enum | no |  |
| reference_type | character varying | yes |  |
| reference_id | uuid | yes |  |
| created_at | timestamp with time zone | no | now() |

Indexes: `IDX_a8d672079a8cd5ace49d5ae1f6`; `PK_7dc03d92f242dd489d33b80d063`

### `reviews`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| order_item_id | uuid | no | → `order_items` (on delete restrict) |
| product_id | uuid | no | → `products` (on delete restrict) |
| farmer_id | uuid | no | → `farmer_profiles` (on delete restrict) |
| buyer_id | uuid | no | → `buyer_profiles` (on delete restrict) |
| rating | smallint | no |  |
| comment | character varying | yes |  |
| status | reviews_status_enum | no | 'VISIBLE'::reviews_status_enum |
| hidden_reason | text | yes |  |
| hidden_by | uuid | yes | → `users` (on delete set null) |
| edited_at | timestamp with time zone | yes |  |
| created_at | timestamp with time zone | no | now() |
| updated_at | timestamp with time zone | no | now() |

Indexes: `IDX_reviews_buyer_created`; `IDX_reviews_farmer_created`; `IDX_reviews_product_visible`; `PK_231ae565c273ee700b283f15c1d`; `UQ_eb97a06e4fcd030190bd8155dae`

### `wishlist_items`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| buyer_id | uuid | no | → `buyer_profiles` (on delete cascade) |
| product_id | uuid | no | → `products` (on delete cascade) |
| created_at | timestamp with time zone | no | now() |

Indexes: `IDX_wishlist_items_product`; `PK_0bd52924a97cda208ed2a07bd69`; `UQ_wishlist_items_buyer_product`

### `product_reports`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| product_id | uuid | no | → `products` (on delete restrict) |
| reporter_buyer_id | uuid | no | → `buyer_profiles` (on delete restrict) |
| reason | product_reports_reason_enum | no |  |
| description | character varying | yes |  |
| status | product_reports_status_enum | no | 'PENDING'::product_reports_status_enum |
| admin_note | text | yes |  |
| reviewed_by | uuid | yes | → `users` (on delete set null) |
| reviewed_at | timestamp with time zone | yes |  |
| action_taken | product_reports_action_taken_enum | no | 'NONE'::product_reports_action_taken_enum |
| created_at | timestamp with time zone | no | now() |
| updated_at | timestamp with time zone | no | now() |

Indexes: `IDX_product_reports_product`; `IDX_product_reports_status_created`; `PK_57b3bd50de73401641fd93a2fcf`; `UQ_product_reports_open`

## Cart, checkout and orders

### `carts`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| buyer_id | uuid | no | → `buyer_profiles` (on delete cascade) |
| created_at | timestamp with time zone | no | now() |
| updated_at | timestamp with time zone | no | now() |

Indexes: `PK_b5f695a59f5ebb50af3c8160816`; `UQ_eef2fb4d1af19f8cd8a7a069fcf`

### `cart_items`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| cart_id | uuid | no | → `carts` (on delete cascade) |
| product_id | uuid | no | → `products` (on delete cascade) |
| quantity | numeric | no |  |
| created_at | timestamp with time zone | no | now() |

Indexes: `PK_6fccf5ec03c172d27a28a82928b`; `UQ_dba960dbfd8636893d3c7acb18d`

### `checkout_groups`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| group_number | character varying | no |  |
| buyer_id | uuid | no | → `buyer_profiles` (on delete restrict) |
| payment_method | checkout_groups_payment_method_enum | no |  |
| payment_status | checkout_groups_payment_status_enum | no |  |
| items_total | numeric | no |  |
| delivery_total | numeric | no |  |
| grand_total | numeric | no |  |
| currency | character | no | 'BDT'::bpchar |
| expires_at | timestamp with time zone | yes |  |
| paid_at | timestamp with time zone | yes |  |
| created_at | timestamp with time zone | no | now() |
| updated_at | timestamp with time zone | no | now() |

Indexes: `IDX_checkout_groups_buyer_created`; `IDX_checkout_groups_pending_expiry`; `PK_74f5bfeebd2b419f47a17bea8f6`; `UQ_28d4902a3d642579416c601455a`

### `orders`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| order_number | character varying | no |  |
| checkout_group_id | uuid | yes | → `checkout_groups` (on delete restrict) |
| buyer_id | uuid | no | → `buyer_profiles` (on delete restrict) |
| farmer_id | uuid | no | → `farmer_profiles` (on delete restrict) |
| status | orders_status_enum | no | 'PENDING'::orders_status_enum |
| subtotal | numeric | no |  |
| delivery_fee | numeric | no |  |
| delivery_distance_km | numeric | yes |  |
| delivery_fuel_price | numeric | yes |  |
| pickup_district | character varying | yes |  |
| total_amount | numeric | no |  |
| payment_method | orders_payment_method_enum | no | 'CASH_ON_DELIVERY'::orders_payment_method_enum |
| payment_status | orders_payment_status_enum | no | 'UNPAID'::orders_payment_status_enum |
| paid_at | timestamp with time zone | yes |  |
| refund_ref | character varying | yes |  |
| refunded_at | timestamp with time zone | yes |  |
| ship_recipient_name | character varying | no |  |
| ship_phone | character varying | no |  |
| ship_division | character varying | no |  |
| ship_district | character varying | no |  |
| ship_upazila | character varying | no |  |
| ship_address_line | character varying | no |  |
| note | text | yes |  |
| rejection_reason | text | yes |  |
| cancellation_reason | text | yes |  |
| delivered_at | timestamp with time zone | yes |  |
| completed_at | timestamp with time zone | yes |  |
| created_at | timestamp with time zone | no | now() |
| updated_at | timestamp with time zone | no | now() |

Indexes: `IDX_orders_buyer_created`; `IDX_orders_checkout_group`; `IDX_orders_farmer_status_created`; `IDX_orders_status`; `IDX_orders_status_completed`; `PK_710e2d4957aa5878dfe94e4ac2f`; `UQ_75eba1c6b1a66b09f2a97e6927b`

### `order_items`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| order_id | uuid | no | → `orders` (on delete cascade) |
| product_id | uuid | no | → `products` (on delete restrict) |
| product_name | character varying | no |  |
| unit | order_items_unit_enum | no |  |
| unit_price | numeric | no |  |
| quantity | numeric | no |  |
| line_total | numeric | no |  |

Indexes: `IDX_145532db85752b29c57d2b7b1f`; `IDX_order_items_product`; `PK_005269d8574e6fac0493715c308`

### `order_status_history`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| order_id | uuid | no | → `orders` (on delete cascade) |
| from_status | orders_status_enum | yes |  |
| to_status | orders_status_enum | no |  |
| actor_user_id | uuid | yes | → `users` (on delete set null) |
| actor_role | users_role_enum | yes |  |
| reason | text | yes |  |
| created_at | timestamp with time zone | no | now() |

Indexes: `IDX_order_status_history_order_created`; `PK_e6c66d853f155531985fc4f6ec8`

## Delivery and pricing

### `deliveries`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| order_id | uuid | no | → `orders` (on delete restrict) |
| transporter_id | uuid | no | → `transporter_profiles` (on delete restrict) |
| status | deliveries_status_enum | no | 'ASSIGNED'::deliveries_status_enum |
| pickup_district | character varying | no |  |
| drop_district | character varying | no |  |
| distance_km | numeric | no |  |
| fuel_price_snapshot | numeric | no |  |
| fare_amount | numeric | no |  |
| assigned_by | uuid | yes | → `users` (on delete set null) |
| failure_reason | text | yes |  |
| assigned_at | timestamp with time zone | no |  |
| picked_up_at | timestamp with time zone | yes |  |
| in_transit_at | timestamp with time zone | yes |  |
| declined_reason | text | yes |  |
| delivered_at | timestamp with time zone | yes |  |
| created_at | timestamp with time zone | no | now() |
| updated_at | timestamp with time zone | no | now() |

Indexes: `IDX_deliveries_order`; `IDX_deliveries_status`; `IDX_deliveries_transporter_status`; `PK_a6ef225c5c5f0974e503bfb731f`; `UQ_deliveries_active_order`

### `district_locations`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| district | character varying | no |  |
| latitude | numeric | no |  |
| longitude | numeric | no |  |

Indexes: `PK_8a1c788b3ab8e5721104b9a3351`

### `fuel_prices`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| fuel_type | fuel_prices_fuel_type_enum | no |  |
| price_per_liter | numeric | no |  |
| effective_from | date | no |  |
| created_by | uuid | yes | → `users` (on delete set null) |

Indexes: `PK_1344bad7904a8d7439e1474798a`; `UQ_a9df5187691b3aded3212127241`

### `delivery_settings`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| mileage_km_per_liter | numeric | no |  |
| operating_factor | numeric | no |  |
| base_fare | numeric | no |  |
| min_fare | numeric | no |  |
| road_distance_factor | numeric | no |  |

Indexes: `PK_4e465b6ab6d5d228142f32ec5d5`; `UQ_delivery_settings_single_row`

## Payments and subscriptions

### `payment_transactions`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| tran_id | character varying | no |  |
| purpose | payment_transactions_purpose_enum | no |  |
| checkout_group_id | uuid | yes | → `checkout_groups` (on delete restrict) |
| farmer_subscription_id | uuid | yes | → `farmer_subscriptions` (on delete restrict) |
| user_id | uuid | no | → `users` (on delete restrict) |
| amount | numeric | no |  |
| currency | character | no | 'BDT'::bpchar |
| status | payment_transactions_status_enum | no | 'INITIATED'::payment_transactions_status_enum |
| gateway | character varying | no | 'SSLCOMMERZ'::character varying (column default only; the app always writes the active gateway, e.g. STRIPE) |
| session_key | character varying | yes |  |
| gateway_url | character varying | yes |  |
| val_id | character varying | yes |  |
| bank_tran_id | character varying | yes |  |
| card_type | character varying | yes |  |
| risk_level | smallint | yes |  |
| on_hold | boolean | no | false |
| validated_amount | numeric | yes |  |
| failure_reason | character varying | yes |  |
| requires_refund | boolean | no | false |
| refund_status | payment_transactions_refund_status_enum | yes |  |
| refund_ref_id | character varying | yes |  |
| validated_at | timestamp with time zone | yes |  |
| created_at | timestamp with time zone | no | now() |
| updated_at | timestamp with time zone | no | now() |

Indexes: `IDX_payment_transactions_group`; `IDX_payment_transactions_status_created`; `IDX_payment_transactions_subscription`; `PK_d32b3c6b0d2c1d22604cbcc8c49`; `UQ_66dd824428ff63c6c6d5c9d24d9`

### `payment_events`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| payment_transaction_id | uuid | yes | → `payment_transactions` (on delete cascade) |
| source | payment_events_source_enum | no |  |
| tran_id | character varying | yes |  |
| payload | jsonb | no | '{}'::jsonb |
| processed | boolean | no | false |
| processing_note | character varying | yes |  |
| created_at | timestamp with time zone | no | now() |

Indexes: `IDX_payment_events_tx_created`; `PK_9f1d16fc78b33e676940a32e8b5`

### `subscription_plans`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| code | character varying | no |  |
| name | character varying | no |  |
| tier | subscription_plans_tier_enum | no |  |
| price_bdt | numeric | no |  |
| duration_days | integer | yes |  |
| features | jsonb | no | '[]'::jsonb |
| is_active | boolean | no | true |
| created_at | timestamp with time zone | no | now() |
| updated_at | timestamp with time zone | no | now() |

Indexes: `PK_9ab8fe6918451ab3d0a4fb6bb0c`; `UQ_2d2df70a81d37c893ef216caf8a`

### `farmer_subscriptions`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| farmer_id | uuid | no | → `farmer_profiles` (on delete restrict) |
| plan_id | uuid | no | → `subscription_plans` (on delete restrict) |
| status | farmer_subscriptions_status_enum | no |  |
| starts_at | timestamp with time zone | yes |  |
| expires_at | timestamp with time zone | yes |  |
| price_snapshot | numeric | no |  |
| duration_days_snapshot | integer | no |  |
| source | farmer_subscriptions_source_enum | no |  |
| granted_by | uuid | yes | → `users` (on delete set null) |
| note | text | yes |  |
| cancelled_at | timestamp with time zone | yes |  |
| reminder_sent_at | timestamp with time zone | yes |  |
| created_at | timestamp with time zone | no | now() |
| updated_at | timestamp with time zone | no | now() |

Indexes: `IDX_farmer_subscriptions_farmer_status_expires`; `IDX_farmer_subscriptions_status_expires`; `PK_8b4b28936b9f6e3fd2071f9d368`; `UQ_farmer_subscriptions_one_pending`

## Platform

### `notifications`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| user_id | uuid | no | → `users` (on delete cascade) |
| type | character varying | no |  |
| title | character varying | no |  |
| message | text | no |  |
| resource_type | character varying | yes |  |
| resource_id | uuid | yes |  |
| is_read | boolean | no | false |
| created_at | timestamp with time zone | no | now() |

Indexes: `IDX_notifications_user_created`; `IDX_notifications_user_unread`; `PK_6a72c3c0f683f6462415e653c3a`

### `admin_action_logs`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| admin_id | uuid | no | → `users` (on delete restrict) |
| action | admin_action_logs_action_enum | no |  |
| resource_type | character varying | no |  |
| resource_id | uuid | no |  |
| reason | text | yes |  |
| created_at | timestamp with time zone | no | now() |

Indexes: `IDX_979a00c4fdc7a5844d150429cc`; `IDX_c8b8788b4ba8495a66b255650e`; `PK_1cbd6d5a6c8cc626adaa7655bc4`

### `chat_conversations`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| user_id | uuid | no | → `users` (on delete cascade) |
| title | character varying | no |  |
| last_message_at | timestamp with time zone | yes |  |
| created_at | timestamp with time zone | no | now() |
| updated_at | timestamp with time zone | no | now() |

Indexes: `IDX_chat_conversations_user_last`; `PK_ff117d9f57807c4f2e3034a39f3`

### `chat_messages`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| conversation_id | uuid | no | → `chat_conversations` (on delete cascade) |
| role | chat_messages_role_enum | no |  |
| content | text | no |  |
| tool_name | character varying | yes |  |
| tool_args | jsonb | yes |  |
| tool_meta | jsonb | yes |  |
| prompt_tokens | integer | yes |  |
| completion_tokens | integer | yes |  |
| provider | character varying | yes |  |
| created_at | timestamp with time zone | no | now() |

Indexes: `IDX_chat_messages_conversation_created`; `PK_40c55ee0e571e268b0d3cd37d10`

### `migrations`

| Column | Type | Null | Default / reference |
|---|---|---|---|
| id | integer | no | nextval('migrations_id_seq'::regclass) |
| timestamp | bigint | no |  |
| name | character varying | no |  |

Indexes: `PK_8c82d7f526340ab734260ea46be`

## Enum types

| Type | Values |
|---|---|
| admin_action_logs_action_enum | VERIFY_FARMER, REJECT_FARMER, VERIFY_TRANSPORTER, REJECT_TRANSPORTER, SUSPEND_USER, ACTIVATE_USER, CANCEL_ORDER, ASSIGN_TRANSPORTER, MODERATE_PRODUCT, UPDATE_FUEL_PRICE, UPDATE_DELIVERY_SETTINGS, CATEGORY_CHANGE, BLOCK_PRODUCT, UNBLOCK_PRODUCT, HIDE_REVIEW, UNHIDE_REVIEW, RESOLVE_PRODUCT_REPORT, GRANT_SUBSCRIPTION, REVOKE_SUBSCRIPTION, UPDATE_SUBSCRIPTION_PLAN, MARK_REFUNDED, RELEASE_PAYMENT |
| buyer_profiles_buyer_type_enum | INDIVIDUAL, RETAILER, RESTAURANT, WHOLESALER |
| chat_messages_role_enum | USER, ASSISTANT, TOOL |
| checkout_groups_payment_method_enum | CASH_ON_DELIVERY, SSLCOMMERZ, STRIPE |
| checkout_groups_payment_status_enum | UNPAID, PENDING, PAID, FAILED, EXPIRED |
| deliveries_status_enum | ASSIGNED, PICKED_UP, IN_TRANSIT, DELIVERED, FAILED |
| farmer_profiles_verification_status_enum | PENDING, VERIFIED, REJECTED |
| farmer_subscriptions_source_enum | PAYMENT, ADMIN_GRANT |
| farmer_subscriptions_status_enum | PENDING_PAYMENT, ACTIVE, EXPIRED, CANCELLED, PAYMENT_FAILED |
| fuel_prices_fuel_type_enum | DIESEL |
| order_items_unit_enum | KG, MAUND, DOZEN, PIECE, LITER |
| orders_payment_method_enum | CASH_ON_DELIVERY, SSLCOMMERZ, STRIPE |
| orders_payment_status_enum | UNPAID, PENDING, PAID, FAILED, REFUND_PENDING, REFUNDED |
| orders_status_enum | PAYMENT_PENDING, PENDING, ACCEPTED, REJECTED, PREPARING, READY_FOR_PICKUP, IN_TRANSIT, DELIVERED, COMPLETED, CANCELLED |
| payment_events_source_enum | SUCCESS, FAIL, CANCEL, IPN, VALIDATION, QUERY |
| payment_transactions_purpose_enum | ORDER_CHECKOUT, SUBSCRIPTION |
| payment_transactions_refund_status_enum | PENDING, REFUNDED |
| payment_transactions_status_enum | INITIATED, SUCCESS, FAILED, CANCELLED, EXPIRED |
| product_reports_action_taken_enum | NONE, PRODUCT_BLOCKED |
| product_reports_reason_enum | INCORRECT_INFO, MISLEADING_PRICE, FAKE_OR_DUPLICATE, SUSPICIOUS_SELLER, INAPPROPRIATE_CONTENT, QUALITY_CONCERN, OTHER |
| product_reports_status_enum | PENDING, UNDER_REVIEW, RESOLVED, REJECTED |
| products_moderation_status_enum | VISIBLE, BLOCKED |
| products_status_enum | DRAFT, ACTIVE, OUT_OF_STOCK, ARCHIVED |
| products_unit_enum | KG, MAUND, DOZEN, PIECE, LITER |
| reviews_status_enum | VISIBLE, HIDDEN |
| stock_adjustments_reason_enum | MANUAL_UPDATE, ORDER_RESERVED, ORDER_RESTORED |
| subscription_plans_tier_enum | FREE, PREMIUM |
| transporter_profiles_availability_enum | AVAILABLE, UNAVAILABLE |
| transporter_profiles_vehicle_type_enum | PICKUP, TRUCK, COVERED_VAN |
| transporter_profiles_verification_status_enum | PENDING, VERIFIED, REJECTED |
| users_role_enum | ADMIN, FARMER, BUYER, TRANSPORTER |
| users_status_enum | ACTIVE, SUSPENDED |
