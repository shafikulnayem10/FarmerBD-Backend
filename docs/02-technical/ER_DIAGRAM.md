# ER diagram

Generated from the migrated schema. Rendered by GitHub and most Markdown viewers.
Full column list: [DATABASE_DESIGN.md](DATABASE_DESIGN.md).

```mermaid
erDiagram
  users {
    uuid id PK
    varchar full_name
    varchar email
    varchar phone
    varchar password_hash
    enum role
    enum status
    timestamptz created_at
    timestamptz updated_at
    integer token_version
  }
  farmer_profiles {
    uuid id PK
    uuid user_id FK
    varchar farm_name
    varchar division
    varchar district
    varchar upazila
    varchar address_line
    numeric farm_size_acres
    array primary_crops
    text bio
    varchar profile_image_url
    varchar profile_image_key
    enum verification_status
    timestamptz created_at
    timestamptz updated_at
  }
  buyer_profiles {
    uuid id PK
    uuid user_id FK
    enum buyer_type
    varchar business_name
    timestamptz created_at
    timestamptz updated_at
  }
  delivery_addresses {
    uuid id PK
    uuid buyer_id FK
    varchar label
    varchar recipient_name
    varchar phone
    varchar division
    varchar district
    varchar upazila
    varchar address_line
    boolean is_default
    timestamptz created_at
    timestamptz updated_at
  }
  transporter_profiles {
    uuid id PK
    uuid user_id FK
    enum vehicle_type
    varchar vehicle_number
    numeric capacity_kg
    varchar license_number
    varchar base_district
    array service_districts
    enum availability
    enum verification_status
    text rejection_reason
    uuid verified_by FK
    timestamptz verified_at
    timestamptz created_at
    timestamptz updated_at
  }
  categories {
    uuid id PK
    varchar name
    varchar slug
    boolean is_active
    timestamptz created_at
  }
  products {
    uuid id PK
    uuid farmer_id FK
    uuid category_id FK
    varchar name
    text description
    enum unit
    numeric price_per_unit
    numeric available_quantity
    numeric min_order_quantity
    numeric low_stock_threshold
    date harvest_date
    date available_from
    enum status
    enum moderation_status
    text moderation_reason
    uuid moderated_by FK
    timestamptz moderated_at
    numeric rating_avg
    integer rating_count
    timestamptz deleted_at
    timestamptz created_at
    timestamptz updated_at
  }
  product_images {
    uuid id PK
    uuid product_id FK
    varchar url
    varchar storage_key
    integer width
    integer height
    integer bytes
    smallint sort_order
    boolean is_primary
    timestamptz created_at
  }
  stock_adjustments {
    uuid id PK
    uuid product_id FK
    uuid changed_by FK
    numeric old_quantity
    numeric new_quantity
    enum reason
    varchar reference_type
    uuid reference_id
    timestamptz created_at
  }
  reviews {
    uuid id PK
    uuid order_item_id FK
    uuid product_id FK
    uuid farmer_id FK
    uuid buyer_id FK
    smallint rating
    varchar comment
    enum status
    text hidden_reason
    uuid hidden_by FK
    timestamptz edited_at
    timestamptz created_at
    timestamptz updated_at
  }
  wishlist_items {
    uuid id PK
    uuid buyer_id FK
    uuid product_id FK
    timestamptz created_at
  }
  product_reports {
    uuid id PK
    uuid product_id FK
    uuid reporter_buyer_id FK
    enum reason
    varchar description
    enum status
    text admin_note
    uuid reviewed_by FK
    timestamptz reviewed_at
    enum action_taken
    timestamptz created_at
    timestamptz updated_at
  }
  carts {
    uuid id PK
    uuid buyer_id FK
    timestamptz created_at
    timestamptz updated_at
  }
  cart_items {
    uuid id PK
    uuid cart_id FK
    uuid product_id FK
    numeric quantity
    timestamptz created_at
  }
  checkout_groups {
    uuid id PK
    varchar group_number
    uuid buyer_id FK
    enum payment_method
    enum payment_status
    numeric items_total
    numeric delivery_total
    numeric grand_total
    character currency
    timestamptz expires_at
    timestamptz paid_at
    timestamptz created_at
    timestamptz updated_at
  }
  orders {
    uuid id PK
    varchar order_number
    uuid checkout_group_id FK
    uuid buyer_id FK
    uuid farmer_id FK
    enum status
    numeric subtotal
    numeric delivery_fee
    numeric delivery_distance_km
    numeric delivery_fuel_price
    varchar pickup_district
    numeric total_amount
    enum payment_method
    enum payment_status
    timestamptz paid_at
    varchar refund_ref
    timestamptz refunded_at
    varchar ship_recipient_name
    varchar ship_phone
    varchar ship_division
    varchar ship_district
    varchar ship_upazila
    varchar ship_address_line
    text note
    text rejection_reason
    text cancellation_reason
    timestamptz delivered_at
    timestamptz completed_at
    timestamptz created_at
    timestamptz updated_at
  }
  order_items {
    uuid id PK
    uuid order_id FK
    uuid product_id FK
    varchar product_name
    enum unit
    numeric unit_price
    numeric quantity
    numeric line_total
  }
  order_status_history {
    uuid id PK
    uuid order_id FK
    enum from_status
    enum to_status
    uuid actor_user_id FK
    enum actor_role
    text reason
    timestamptz created_at
  }
  deliveries {
    uuid id PK
    uuid order_id FK
    uuid transporter_id FK
    enum status
    varchar pickup_district
    varchar drop_district
    numeric distance_km
    numeric fuel_price_snapshot
    numeric fare_amount
    uuid assigned_by FK
    text failure_reason
    timestamptz assigned_at
    timestamptz picked_up_at
    timestamptz in_transit_at
    text declined_reason
    timestamptz delivered_at
    timestamptz created_at
    timestamptz updated_at
  }
  district_locations {
    varchar district
    numeric latitude
    numeric longitude
  }
  fuel_prices {
    uuid id PK
    enum fuel_type
    numeric price_per_liter
    date effective_from
    uuid created_by FK
  }
  delivery_settings {
    uuid id PK
    numeric mileage_km_per_liter
    numeric operating_factor
    numeric base_fare
    numeric min_fare
    numeric road_distance_factor
  }
  payment_transactions {
    uuid id PK
    varchar tran_id
    enum purpose
    uuid checkout_group_id FK
    uuid farmer_subscription_id FK
    uuid user_id FK
    numeric amount
    character currency
    enum status
    varchar gateway
    varchar session_key
    varchar gateway_url
    varchar val_id
    varchar bank_tran_id
    varchar card_type
    smallint risk_level
    boolean on_hold
    numeric validated_amount
    varchar failure_reason
    boolean requires_refund
    enum refund_status
    varchar refund_ref_id
    timestamptz validated_at
    timestamptz created_at
    timestamptz updated_at
  }
  payment_events {
    uuid id PK
    uuid payment_transaction_id FK
    enum source
    varchar tran_id
    jsonb payload
    boolean processed
    varchar processing_note
    timestamptz created_at
  }
  subscription_plans {
    uuid id PK
    varchar code
    varchar name
    enum tier
    numeric price_bdt
    integer duration_days
    jsonb features
    boolean is_active
    timestamptz created_at
    timestamptz updated_at
  }
  farmer_subscriptions {
    uuid id PK
    uuid farmer_id FK
    uuid plan_id FK
    enum status
    timestamptz starts_at
    timestamptz expires_at
    numeric price_snapshot
    integer duration_days_snapshot
    enum source
    uuid granted_by FK
    text note
    timestamptz cancelled_at
    timestamptz reminder_sent_at
    timestamptz created_at
    timestamptz updated_at
  }
  notifications {
    uuid id PK
    uuid user_id FK
    varchar type
    varchar title
    text message
    varchar resource_type
    uuid resource_id
    boolean is_read
    timestamptz created_at
  }
  admin_action_logs {
    uuid id PK
    uuid admin_id FK
    enum action
    varchar resource_type
    uuid resource_id
    text reason
    timestamptz created_at
  }
  chat_conversations {
    uuid id PK
    uuid user_id FK
    varchar title
    timestamptz last_message_at
    timestamptz created_at
    timestamptz updated_at
  }
  chat_messages {
    uuid id PK
    uuid conversation_id FK
    enum role
    text content
    varchar tool_name
    jsonb tool_args
    jsonb tool_meta
    integer prompt_tokens
    integer completion_tokens
    varchar provider
    timestamptz created_at
  }
  users ||--o{ admin_action_logs : "admin_id"
  users ||--o{ buyer_profiles : "user_id"
  carts ||--o{ cart_items : "cart_id"
  products ||--o{ cart_items : "product_id"
  buyer_profiles ||--o{ carts : "buyer_id"
  users ||--o{ chat_conversations : "user_id"
  chat_conversations ||--o{ chat_messages : "conversation_id"
  buyer_profiles ||--o{ checkout_groups : "buyer_id"
  users ||--o{ deliveries : "assigned_by"
  orders ||--o{ deliveries : "order_id"
  transporter_profiles ||--o{ deliveries : "transporter_id"
  buyer_profiles ||--o{ delivery_addresses : "buyer_id"
  users ||--o{ farmer_profiles : "user_id"
  farmer_profiles ||--o{ farmer_subscriptions : "farmer_id"
  users ||--o{ farmer_subscriptions : "granted_by"
  subscription_plans ||--o{ farmer_subscriptions : "plan_id"
  users ||--o{ fuel_prices : "created_by"
  users ||--o{ notifications : "user_id"
  orders ||--o{ order_items : "order_id"
  products ||--o{ order_items : "product_id"
  users ||--o{ order_status_history : "actor_user_id"
  orders ||--o{ order_status_history : "order_id"
  buyer_profiles ||--o{ orders : "buyer_id"
  checkout_groups ||--o{ orders : "checkout_group_id"
  farmer_profiles ||--o{ orders : "farmer_id"
  payment_transactions ||--o{ payment_events : "payment_transaction_id"
  checkout_groups ||--o{ payment_transactions : "checkout_group_id"
  farmer_subscriptions ||--o{ payment_transactions : "farmer_subscription_id"
  users ||--o{ payment_transactions : "user_id"
  products ||--o{ product_images : "product_id"
  products ||--o{ product_reports : "product_id"
  buyer_profiles ||--o{ product_reports : "reporter_buyer_id"
  users ||--o{ product_reports : "reviewed_by"
  categories ||--o{ products : "category_id"
  farmer_profiles ||--o{ products : "farmer_id"
  users ||--o{ products : "moderated_by"
  buyer_profiles ||--o{ reviews : "buyer_id"
  farmer_profiles ||--o{ reviews : "farmer_id"
  users ||--o{ reviews : "hidden_by"
  order_items ||--o{ reviews : "order_item_id"
  products ||--o{ reviews : "product_id"
  users ||--o{ stock_adjustments : "changed_by"
  products ||--o{ stock_adjustments : "product_id"
  users ||--o{ transporter_profiles : "user_id"
  users ||--o{ transporter_profiles : "verified_by"
  buyer_profiles ||--o{ wishlist_items : "buyer_id"
  products ||--o{ wishlist_items : "product_id"
```
