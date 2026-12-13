
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "ad_connections": {
                  Row: {
                    "account_name": string,"connected_at": string,"connected_by": string | null,"connection_expires_at": string | null,"currency": string,"external_account_id": string,"extra": NonNullable<Json>,"health": NonNullable<Json>,"id": string,"last_checked_at": string | null,"mode": string,"pixel_id": string | null,"pixel_status": string | null,"platform": string,"profile_id": string | null,"profile_name": string | null,"scopes": (string)[],"status": string,"timezone": string,"token_expires_at": string | null,"updated_at": string,"vault_secret_id": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_name": string,"connected_at"?: string,"connected_by"?: string | null,"connection_expires_at"?: string | null,"currency": string,"external_account_id": string,"extra"?: NonNullable<Json>,"health"?: NonNullable<Json>,"id"?: string,"last_checked_at"?: string | null,"mode": string,"pixel_id"?: string | null,"pixel_status"?: string | null,"platform": string,"profile_id"?: string | null,"profile_name"?: string | null,"scopes"?: (string)[],"status"?: string,"timezone": string,"token_expires_at"?: string | null,"updated_at"?: string,"vault_secret_id"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "account_name"?: string,"connected_at"?: string,"connected_by"?: string | null,"connection_expires_at"?: string | null,"currency"?: string,"external_account_id"?: string,"extra"?: NonNullable<Json>,"health"?: NonNullable<Json>,"id"?: string,"last_checked_at"?: string | null,"mode"?: string,"pixel_id"?: string | null,"pixel_status"?: string | null,"platform"?: string,"profile_id"?: string | null,"profile_name"?: string | null,"scopes"?: (string)[],"status"?: string,"timezone"?: string,"token_expires_at"?: string | null,"updated_at"?: string,"vault_secret_id"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ad_connections_platform_fkey"
      columns: ["platform"]
isOneToOne: false
      referencedRelation: "platforms"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "ad_connections_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"ad_edits": {
                  Row: {
                    "ad_id": string,"after": Json | null,"before": Json | null,"created_at": string,"edited_by": string | null,"field": string,"id": string,"instruction": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_id": string,"after"?: Json | null,"before"?: Json | null,"created_at"?: string,"edited_by"?: string | null,"field": string,"id"?: string,"instruction"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "ad_id"?: string,"after"?: Json | null,"before"?: Json | null,"created_at"?: string,"edited_by"?: string | null,"field"?: string,"id"?: string,"instruction"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ad_edits_ad_id_fkey"
      columns: ["ad_id"]
isOneToOne: false
      referencedRelation: "ads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ad_edits_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"ads": {
                  Row: {
                    "ai_generated": boolean,"approved_at": string | null,"approved_by": string | null,"based_on_ad_id": string | null,"brand_id": string,"campaign_id": string,"concept_id": string | null,"copy": Json | null,"created_at": string,"critic": Json | null,"critic_attempts": number,"embedding": string | null,"error": string | null,"explores": boolean,"fact_ids": (string)[],"format": string,"group_id": string,"id": string,"judge_rank": number | null,"judge_score": number | null,"locks": (string)[],"name": string,"prompt_versions": NonNullable<Json>,"status": string,"tested": Json | null,"traits": Json | null,"updated_at": string,"version": number,"video_script": Json | null,"visual_spec": Json | null,"why": NonNullable<Json>,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ai_generated"?: boolean,"approved_at"?: string | null,"approved_by"?: string | null,"based_on_ad_id"?: string | null,"brand_id": string,"campaign_id": string,"concept_id"?: string | null,"copy"?: Json | null,"created_at"?: string,"critic"?: Json | null,"critic_attempts"?: number,"embedding"?: string | null,"error"?: string | null,"explores"?: boolean,"fact_ids"?: (string)[],"format": string,"group_id": string,"id"?: string,"judge_rank"?: number | null,"judge_score"?: number | null,"locks"?: (string)[],"name": string,"prompt_versions"?: NonNullable<Json>,"status"?: string,"tested"?: Json | null,"traits"?: Json | null,"updated_at"?: string,"version"?: number,"video_script"?: Json | null,"visual_spec"?: Json | null,"why"?: NonNullable<Json>,"workspace_id": string
                  }
                  Update: {
                    "ai_generated"?: boolean,"approved_at"?: string | null,"approved_by"?: string | null,"based_on_ad_id"?: string | null,"brand_id"?: string,"campaign_id"?: string,"concept_id"?: string | null,"copy"?: Json | null,"created_at"?: string,"critic"?: Json | null,"critic_attempts"?: number,"embedding"?: string | null,"error"?: string | null,"explores"?: boolean,"fact_ids"?: (string)[],"format"?: string,"group_id"?: string,"id"?: string,"judge_rank"?: number | null,"judge_score"?: number | null,"locks"?: (string)[],"name"?: string,"prompt_versions"?: NonNullable<Json>,"status"?: string,"tested"?: Json | null,"traits"?: Json | null,"updated_at"?: string,"version"?: number,"video_script"?: Json | null,"visual_spec"?: Json | null,"why"?: NonNullable<Json>,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ads_based_on_ad_id_fkey"
      columns: ["based_on_ad_id"]
isOneToOne: false
      referencedRelation: "ads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ads_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ads_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ads_concept_id_fkey"
      columns: ["concept_id"]
isOneToOne: false
      referencedRelation: "concepts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ads_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "audience_groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ads_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"advanced_options": {
                  Row: {
                    "checked_at": string,"detail": string,"enabled": boolean,"field": string,"goals": (string)[],"is_default": boolean,"kind": string,"label": string,"max": number | null,"min": number | null,"needs_amount": boolean,"platform": string,"position": number,"source_url": string | null,"value": string,"verified": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "checked_at"?: string,"detail": string,"enabled"?: boolean,"field": string,"goals"?: (string)[],"is_default"?: boolean,"kind"?: string,"label": string,"max"?: number | null,"min"?: number | null,"needs_amount"?: boolean,"platform": string,"position"?: number,"source_url"?: string | null,"value"?: string,"verified"?: boolean
                  }
                  Update: {
                    "checked_at"?: string,"detail"?: string,"enabled"?: boolean,"field"?: string,"goals"?: (string)[],"is_default"?: boolean,"kind"?: string,"label"?: string,"max"?: number | null,"min"?: number | null,"needs_amount"?: boolean,"platform"?: string,"position"?: number,"source_url"?: string | null,"value"?: string,"verified"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "advanced_options_platform_fkey"
      columns: ["platform"]
isOneToOne: false
      referencedRelation: "platforms"
      referencedColumns: ["key"]
    }
                  ]
                },"assets": {
                  Row: {
                    "ad_id": string | null,"aspect": string | null,"brand_id": string,"cache_key": string | null,"campaign_id": string | null,"cost_usd": number,"created_at": string,"duration_seconds": number | null,"error": string | null,"height": number | null,"id": string,"kind": string,"latency_ms": number | null,"mime": string | null,"model_id": string | null,"params": NonNullable<Json>,"position": number,"prompt": string | null,"request_id": string | null,"seed": number | null,"source_asset_ids": (string)[],"status": string,"storage_path": string | null,"task": string | null,"updated_at": string,"width": number | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_id"?: string | null,"aspect"?: string | null,"brand_id": string,"cache_key"?: string | null,"campaign_id"?: string | null,"cost_usd"?: number,"created_at"?: string,"duration_seconds"?: number | null,"error"?: string | null,"height"?: number | null,"id"?: string,"kind": string,"latency_ms"?: number | null,"mime"?: string | null,"model_id"?: string | null,"params"?: NonNullable<Json>,"position"?: number,"prompt"?: string | null,"request_id"?: string | null,"seed"?: number | null,"source_asset_ids"?: (string)[],"status"?: string,"storage_path"?: string | null,"task"?: string | null,"updated_at"?: string,"width"?: number | null,"workspace_id": string
                  }
                  Update: {
                    "ad_id"?: string | null,"aspect"?: string | null,"brand_id"?: string,"cache_key"?: string | null,"campaign_id"?: string | null,"cost_usd"?: number,"created_at"?: string,"duration_seconds"?: number | null,"error"?: string | null,"height"?: number | null,"id"?: string,"kind"?: string,"latency_ms"?: number | null,"mime"?: string | null,"model_id"?: string | null,"params"?: NonNullable<Json>,"position"?: number,"prompt"?: string | null,"request_id"?: string | null,"seed"?: number | null,"source_asset_ids"?: (string)[],"status"?: string,"storage_path"?: string | null,"task"?: string | null,"updated_at"?: string,"width"?: number | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "assets_ad_id_fkey"
      columns: ["ad_id"]
isOneToOne: false
      referencedRelation: "ads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "assets_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "assets_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "assets_task_fkey"
      columns: ["task"]
isOneToOne: false
      referencedRelation: "model_registry"
      referencedColumns: ["task"]
    },{
      foreignKeyName: "assets_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"audience_groups": {
                  Row: {
                    "brief": NonNullable<Json>,"budget_share": number,"campaign_id": string,"created_at": string,"description": string,"id": string,"is_test": boolean,"name": string,"panel_key": string,"persona_id": string | null,"position": number,"status": string,"targeting": NonNullable<Json>,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brief": NonNullable<Json>,"budget_share"?: number,"campaign_id": string,"created_at"?: string,"description": string,"id"?: string,"is_test"?: boolean,"name": string,"panel_key": string,"persona_id"?: string | null,"position"?: number,"status"?: string,"targeting": NonNullable<Json>,"workspace_id": string
                  }
                  Update: {
                    "brief"?: NonNullable<Json>,"budget_share"?: number,"campaign_id"?: string,"created_at"?: string,"description"?: string,"id"?: string,"is_test"?: boolean,"name"?: string,"panel_key"?: string,"persona_id"?: string | null,"position"?: number,"status"?: string,"targeting"?: NonNullable<Json>,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "audience_groups_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audience_groups_persona_id_fkey"
      columns: ["persona_id"]
isOneToOne: false
      referencedRelation: "personas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audience_groups_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor": string,"actor_id": string | null,"created_at": string,"detail": NonNullable<Json>,"id": number,"target_id": string | null,"target_type": string | null,"workspace_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor"?: string,"actor_id"?: string | null,"created_at"?: string,"detail"?: NonNullable<Json>,"id"?: never,"target_id"?: string | null,"target_type"?: string | null,"workspace_id"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor"?: string,"actor_id"?: string | null,"created_at"?: string,"detail"?: NonNullable<Json>,"id"?: never,"target_id"?: string | null,"target_type"?: string | null,"workspace_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_log_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"banned_phrases": {
                  Row: {
                    "created_at": string,"id": string,"kind": string,"learned_from": string | null,"phrase": string,"reason": string | null,"scope": string,"workspace_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"kind"?: string,"learned_from"?: string | null,"phrase": string,"reason"?: string | null,"scope"?: string,"workspace_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"kind"?: string,"learned_from"?: string | null,"phrase"?: string,"reason"?: string | null,"scope"?: string,"workspace_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "banned_phrases_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"benchmarks": {
                  Row: {
                    "checked_at": string,"country": string,"currency": string | null,"derivation": string | null,"derived": boolean,"goal": string | null,"high": number | null,"id": string,"industry": string,"low": number | null,"metric": string,"mid": number,"platform": string,"published_on": string,"source": string,"source_url": string,"unit": string
                  }
                  ComputedFields: never
                  Insert: {
                    "checked_at": string,"country"?: string,"currency"?: string | null,"derivation"?: string | null,"derived"?: boolean,"goal"?: string | null,"high"?: number | null,"id"?: string,"industry"?: string,"low"?: number | null,"metric": string,"mid": number,"platform": string,"published_on": string,"source": string,"source_url": string,"unit": string
                  }
                  Update: {
                    "checked_at"?: string,"country"?: string,"currency"?: string | null,"derivation"?: string | null,"derived"?: boolean,"goal"?: string | null,"high"?: number | null,"id"?: string,"industry"?: string,"low"?: number | null,"metric"?: string,"mid"?: number,"platform"?: string,"published_on"?: string,"source"?: string,"source_url"?: string,"unit"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "benchmarks_goal_fkey"
      columns: ["goal"]
isOneToOne: false
      referencedRelation: "goals"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "benchmarks_platform_fkey"
      columns: ["platform"]
isOneToOne: false
      referencedRelation: "platforms"
      referencedColumns: ["key"]
    }
                  ]
                },"brand_assets": {
                  Row: {
                    "brand_id": string,"consent": boolean,"created_at": string,"description": string | null,"height": number | null,"id": string,"kind": string,"meta": NonNullable<Json>,"mime": string | null,"product_id": string | null,"source_url": string | null,"storage_path": string | null,"tags": (string)[],"usable": boolean,"width": number | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"consent"?: boolean,"created_at"?: string,"description"?: string | null,"height"?: number | null,"id"?: string,"kind": string,"meta"?: NonNullable<Json>,"mime"?: string | null,"product_id"?: string | null,"source_url"?: string | null,"storage_path"?: string | null,"tags"?: (string)[],"usable"?: boolean,"width"?: number | null,"workspace_id": string
                  }
                  Update: {
                    "brand_id"?: string,"consent"?: boolean,"created_at"?: string,"description"?: string | null,"height"?: number | null,"id"?: string,"kind"?: string,"meta"?: NonNullable<Json>,"mime"?: string | null,"product_id"?: string | null,"source_url"?: string | null,"storage_path"?: string | null,"tags"?: (string)[],"usable"?: boolean,"width"?: number | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "brand_assets_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "brand_assets_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "brand_assets_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"brands": {
                  Row: {
                    "answers": NonNullable<Json>,"card": Json | null,"corrections": NonNullable<Json>,"created_at": string,"creative_settings": NonNullable<Json>,"described": Json | null,"design_profile": Json | null,"id": string,"last_scanned_at": string | null,"market_map": Json | null,"name": string,"next_scan_at": string | null,"positioning": Json | null,"scan_error": string | null,"socials": NonNullable<Json>,"status": string,"updated_at": string,"url": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answers"?: NonNullable<Json>,"card"?: Json | null,"corrections"?: NonNullable<Json>,"created_at"?: string,"creative_settings"?: NonNullable<Json>,"described"?: Json | null,"design_profile"?: Json | null,"id"?: string,"last_scanned_at"?: string | null,"market_map"?: Json | null,"name"?: string,"next_scan_at"?: string | null,"positioning"?: Json | null,"scan_error"?: string | null,"socials"?: NonNullable<Json>,"status"?: string,"updated_at"?: string,"url"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "answers"?: NonNullable<Json>,"card"?: Json | null,"corrections"?: NonNullable<Json>,"created_at"?: string,"creative_settings"?: NonNullable<Json>,"described"?: Json | null,"design_profile"?: Json | null,"id"?: string,"last_scanned_at"?: string | null,"market_map"?: Json | null,"name"?: string,"next_scan_at"?: string | null,"positioning"?: Json | null,"scan_error"?: string | null,"socials"?: NonNullable<Json>,"status"?: string,"updated_at"?: string,"url"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "brands_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"breakdown_rollup_daily": {
                  Row: {
                    "breakdown": string,"campaign_id": string,"conversion_value": number,"date": string,"impressions": number,"link_clicks": number,"platform": string,"results": number,"source": string,"spend": number,"value": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "breakdown": string,"campaign_id": string,"conversion_value": number,"date": string,"impressions": number,"link_clicks": number,"platform": string,"results": number,"source": string,"spend": number,"value": string,"workspace_id": string
                  }
                  Update: {
                    "breakdown"?: string,"campaign_id"?: string,"conversion_value"?: number,"date"?: string,"impressions"?: number,"link_clicks"?: number,"platform"?: string,"results"?: number,"source"?: string,"spend"?: number,"value"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "breakdown_rollup_daily_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "breakdown_rollup_daily_platform_fkey"
      columns: ["platform"]
isOneToOne: false
      referencedRelation: "platforms"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "breakdown_rollup_daily_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"brox_studies": {
                  Row: {
                    "adapter": string,"campaign_id": string,"completed_at": string | null,"created_at": string,"error": string | null,"external_study_id": string | null,"group_id": string,"id": string,"input": NonNullable<Json>,"progress": number,"result": Json | null,"round": number,"status": string,"summary": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "adapter": string,"campaign_id": string,"completed_at"?: string | null,"created_at"?: string,"error"?: string | null,"external_study_id"?: string | null,"group_id": string,"id"?: string,"input": NonNullable<Json>,"progress"?: number,"result"?: Json | null,"round": number,"status"?: string,"summary"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "adapter"?: string,"campaign_id"?: string,"completed_at"?: string | null,"created_at"?: string,"error"?: string | null,"external_study_id"?: string | null,"group_id"?: string,"id"?: string,"input"?: NonNullable<Json>,"progress"?: number,"result"?: Json | null,"round"?: number,"status"?: string,"summary"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "brox_studies_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "brox_studies_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "audience_groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "brox_studies_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"broxdemo_answers": {
                  Row: {
                    "answers": NonNullable<Json>,"created_at": string,"gut_reaction": string | null,"item_order": (string)[],"study_id": string,"twin_ref": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answers": NonNullable<Json>,"created_at"?: string,"gut_reaction"?: string | null,"item_order": (string)[],"study_id": string,"twin_ref": string
                  }
                  Update: {
                    "answers"?: NonNullable<Json>,"created_at"?: string,"gut_reaction"?: string | null,"item_order"?: (string)[],"study_id"?: string,"twin_ref"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "broxdemo_answers_study_id_fkey"
      columns: ["study_id"]
isOneToOne: false
      referencedRelation: "broxdemo_studies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "broxdemo_answers_twin_ref_fkey"
      columns: ["twin_ref"]
isOneToOne: false
      referencedRelation: "broxdemo_twins"
      referencedColumns: ["ref"]
    }
                  ]
                },"broxdemo_studies": {
                  Row: {
                    "attempts": number,"completed_at": string | null,"created_at": string,"error": string | null,"heartbeat_at": string | null,"id": string,"idempotency_key": string,"input": NonNullable<Json>,"item_ids": (string)[],"match_quality": number,"owner": string | null,"progress": number,"requested": number,"result": Json | null,"round": number,"sector": string,"status": string,"twin_refs": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"completed_at"?: string | null,"created_at"?: string,"error"?: string | null,"heartbeat_at"?: string | null,"id": string,"idempotency_key": string,"input": NonNullable<Json>,"item_ids": (string)[],"match_quality": number,"owner"?: string | null,"progress"?: number,"requested": number,"result"?: Json | null,"round": number,"sector": string,"status"?: string,"twin_refs": (string)[]
                  }
                  Update: {
                    "attempts"?: number,"completed_at"?: string | null,"created_at"?: string,"error"?: string | null,"heartbeat_at"?: string | null,"id"?: string,"idempotency_key"?: string,"input"?: NonNullable<Json>,"item_ids"?: (string)[],"match_quality"?: number,"owner"?: string | null,"progress"?: number,"requested"?: number,"result"?: Json | null,"round"?: number,"sector"?: string,"status"?: string,"twin_refs"?: (string)[]
                  }
                  Relationships: [
                    
                  ]
                },"broxdemo_twins": {
                  Row: {
                    "age": number,"audience_key": string,"country": string,"created_at": string,"interests": (string)[],"panel_name": string,"plan": NonNullable<Json>,"position": number,"profile": Json | null,"profiled_at": string | null,"ref": string,"sector": string
                  }
                  ComputedFields: never
                  Insert: {
                    "age": number,"audience_key": string,"country": string,"created_at"?: string,"interests"?: (string)[],"panel_name": string,"plan": NonNullable<Json>,"position": number,"profile"?: Json | null,"profiled_at"?: string | null,"ref": string,"sector": string
                  }
                  Update: {
                    "age"?: number,"audience_key"?: string,"country"?: string,"created_at"?: string,"interests"?: (string)[],"panel_name"?: string,"plan"?: NonNullable<Json>,"position"?: number,"profile"?: Json | null,"profiled_at"?: string | null,"ref"?: string,"sector"?: string
                  }
                  Relationships: [
                    
                  ]
                },"budget_allocations": {
                  Row: {
                    "campaign_id": string,"daily_budget": number,"group_id": string,"platform": string,"updated_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "campaign_id": string,"daily_budget": number,"group_id": string,"platform": string,"updated_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "campaign_id"?: string,"daily_budget"?: number,"group_id"?: string,"platform"?: string,"updated_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "budget_allocations_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "budget_allocations_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "audience_groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "budget_allocations_platform_fkey"
      columns: ["platform"]
isOneToOne: false
      referencedRelation: "platforms"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "budget_allocations_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"budget_reviews": {
                  Row: {
                    "campaign_id": string,"reviewed_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "campaign_id": string,"reviewed_at": string,"workspace_id": string
                  }
                  Update: {
                    "campaign_id"?: string,"reviewed_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "budget_reviews_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: true
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "budget_reviews_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"campaign_platforms": {
                  Row: {
                    "campaign_id": string,"connection_id": string | null,"error": string | null,"formats": (string)[],"objective": string,"platform": string,"reason": string | null,"status": string,"updated_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "campaign_id": string,"connection_id"?: string | null,"error"?: string | null,"formats"?: (string)[],"objective": string,"platform": string,"reason"?: string | null,"status"?: string,"updated_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "campaign_id"?: string,"connection_id"?: string | null,"error"?: string | null,"formats"?: (string)[],"objective"?: string,"platform"?: string,"reason"?: string | null,"status"?: string,"updated_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "campaign_platforms_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "campaign_platforms_connection_id_fkey"
      columns: ["connection_id"]
isOneToOne: false
      referencedRelation: "ad_connections"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "campaign_platforms_platform_fkey"
      columns: ["platform"]
isOneToOne: false
      referencedRelation: "platforms"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "campaign_platforms_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"campaign_reviews": {
                  Row: {
                    "campaign_id": string,"created_at": string,"kept": number,"refused": number,"to_test": NonNullable<Json>,"updated_at": string,"verdict": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "campaign_id": string,"created_at"?: string,"kept"?: number,"refused"?: number,"to_test"?: NonNullable<Json>,"updated_at"?: string,"verdict": string,"workspace_id": string
                  }
                  Update: {
                    "campaign_id"?: string,"created_at"?: string,"kept"?: number,"refused"?: number,"to_test"?: NonNullable<Json>,"updated_at"?: string,"verdict"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "campaign_reviews_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: true
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "campaign_reviews_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"campaigns": {
                  Row: {
                    "advanced": NonNullable<Json>,"brand_id": string,"compare_generic": Json | null,"created_at": string,"created_by": string | null,"currency": string,"duplicated_from": string | null,"ended_at": string | null,"ends_on": string | null,"error": string | null,"goal": string,"graded_at": string | null,"id": string,"is_history": boolean,"is_template": boolean,"landing_url": string | null,"launched_at": string | null,"name": string,"plan": Json | null,"product_id": string | null,"request_text": string | null,"source": string,"starts_on": string | null,"status": string,"target_cost": number | null,"total_budget": number | null,"updated_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "advanced"?: NonNullable<Json>,"brand_id": string,"compare_generic"?: Json | null,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"duplicated_from"?: string | null,"ended_at"?: string | null,"ends_on"?: string | null,"error"?: string | null,"goal": string,"graded_at"?: string | null,"id"?: string,"is_history"?: boolean,"is_template"?: boolean,"landing_url"?: string | null,"launched_at"?: string | null,"name": string,"plan"?: Json | null,"product_id"?: string | null,"request_text"?: string | null,"source"?: string,"starts_on"?: string | null,"status"?: string,"target_cost"?: number | null,"total_budget"?: number | null,"updated_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "advanced"?: NonNullable<Json>,"brand_id"?: string,"compare_generic"?: Json | null,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"duplicated_from"?: string | null,"ended_at"?: string | null,"ends_on"?: string | null,"error"?: string | null,"goal"?: string,"graded_at"?: string | null,"id"?: string,"is_history"?: boolean,"is_template"?: boolean,"landing_url"?: string | null,"launched_at"?: string | null,"name"?: string,"plan"?: Json | null,"product_id"?: string | null,"request_text"?: string | null,"source"?: string,"starts_on"?: string | null,"status"?: string,"target_cost"?: number | null,"total_budget"?: number | null,"updated_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "campaigns_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "campaigns_duplicated_from_fkey"
      columns: ["duplicated_from"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "campaigns_goal_fkey"
      columns: ["goal"]
isOneToOne: false
      referencedRelation: "goals"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "campaigns_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "campaigns_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"competitors": {
                  Row: {
                    "brand_id": string,"card": Json | null,"created_at": string,"id": string,"last_change": Json | null,"last_checked_at": string | null,"name": string,"snapshot": Json | null,"source": string,"status": string,"url": string,"why": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"card"?: Json | null,"created_at"?: string,"id"?: string,"last_change"?: Json | null,"last_checked_at"?: string | null,"name": string,"snapshot"?: Json | null,"source"?: string,"status"?: string,"url": string,"why"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "brand_id"?: string,"card"?: Json | null,"created_at"?: string,"id"?: string,"last_change"?: Json | null,"last_checked_at"?: string | null,"name"?: string,"snapshot"?: Json | null,"source"?: string,"status"?: string,"url"?: string,"why"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "competitors_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "competitors_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"concepts": {
                  Row: {
                    "campaign_id": string,"created_at": string,"draft": NonNullable<Json>,"embedding": string | null,"explores": boolean,"framework_key": string | null,"group_id": string,"id": string,"position": number,"rank": number | null,"score": number | null,"status": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "campaign_id": string,"created_at"?: string,"draft": NonNullable<Json>,"embedding"?: string | null,"explores"?: boolean,"framework_key"?: string | null,"group_id": string,"id"?: string,"position"?: number,"rank"?: number | null,"score"?: number | null,"status"?: string,"workspace_id": string
                  }
                  Update: {
                    "campaign_id"?: string,"created_at"?: string,"draft"?: NonNullable<Json>,"embedding"?: string | null,"explores"?: boolean,"framework_key"?: string | null,"group_id"?: string,"id"?: string,"position"?: number,"rank"?: number | null,"score"?: number | null,"status"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "concepts_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "concepts_framework_key_fkey"
      columns: ["framework_key"]
isOneToOne: false
      referencedRelation: "frameworks"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "concepts_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "audience_groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "concepts_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"demo_entity_events": {
                  Row: {
                    "at": string,"created_at": string,"daily_budget": number | null,"entity_id": string,"id": number,"kind": string,"reason": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "at": string,"created_at"?: string,"daily_budget"?: number | null,"entity_id": string,"id"?: never,"kind": string,"reason"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "at"?: string,"created_at"?: string,"daily_budget"?: number | null,"entity_id"?: string,"id"?: never,"kind"?: string,"reason"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "demo_entity_events_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "platform_entities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "demo_entity_events_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"demo_settings": {
                  Row: {
                    "account_profile": NonNullable<Json>,"clock_real_anchor": string,"clock_run": Json | null,"clock_sim_anchor": string,"clock_speed": number,"history_plan": Json | null,"history_seeded": boolean,"reject_platform": string | null,"replay_mode": boolean,"seed": number,"show_api_requests": boolean,"updated_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_profile"?: NonNullable<Json>,"clock_real_anchor"?: string,"clock_run"?: Json | null,"clock_sim_anchor"?: string,"clock_speed"?: number,"history_plan"?: Json | null,"history_seeded"?: boolean,"reject_platform"?: string | null,"replay_mode"?: boolean,"seed": number,"show_api_requests"?: boolean,"updated_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "account_profile"?: NonNullable<Json>,"clock_real_anchor"?: string,"clock_run"?: Json | null,"clock_sim_anchor"?: string,"clock_speed"?: number,"history_plan"?: Json | null,"history_seeded"?: boolean,"reject_platform"?: string | null,"replay_mode"?: boolean,"seed"?: number,"show_api_requests"?: boolean,"updated_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "demo_settings_reject_platform_fkey"
      columns: ["reject_platform"]
isOneToOne: false
      referencedRelation: "platforms"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "demo_settings_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: true
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"design_references": {
                  Row: {
                    "ad_id": string | null,"campaign_id": string | null,"concept_id": string | null,"created_at": string,"detail": NonNullable<Json>,"id": string,"influence": string,"reference_id": string,"source_url": string | null,"takeaway": string,"title": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_id"?: string | null,"campaign_id"?: string | null,"concept_id"?: string | null,"created_at"?: string,"detail"?: NonNullable<Json>,"id"?: string,"influence"?: string,"reference_id": string,"source_url"?: string | null,"takeaway": string,"title": string,"workspace_id": string
                  }
                  Update: {
                    "ad_id"?: string | null,"campaign_id"?: string | null,"concept_id"?: string | null,"created_at"?: string,"detail"?: NonNullable<Json>,"id"?: string,"influence"?: string,"reference_id"?: string,"source_url"?: string | null,"takeaway"?: string,"title"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "design_references_ad_id_fkey"
      columns: ["ad_id"]
isOneToOne: false
      referencedRelation: "ads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "design_references_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "design_references_concept_id_fkey"
      columns: ["concept_id"]
isOneToOne: false
      referencedRelation: "concepts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "design_references_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"digests": {
                  Row: {
                    "brand_id": string,"content": NonNullable<Json>,"created_at": string,"draft_campaign_id": string | null,"emailed_at": string | null,"id": string,"week_start": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"content": NonNullable<Json>,"created_at"?: string,"draft_campaign_id"?: string | null,"emailed_at"?: string | null,"id"?: string,"week_start": string,"workspace_id": string
                  }
                  Update: {
                    "brand_id"?: string,"content"?: NonNullable<Json>,"created_at"?: string,"draft_campaign_id"?: string | null,"emailed_at"?: string | null,"id"?: string,"week_start"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "digests_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "digests_draft_campaign_id_fkey"
      columns: ["draft_campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "digests_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"facts": {
                  Row: {
                    "active": boolean,"attribution": string | null,"brand_id": string,"created_at": string,"embedding": string | null,"id": string,"kind": string,"product_id": string | null,"quote": string | null,"rating": number | null,"source": string,"source_url": string | null,"text": string,"value": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"attribution"?: string | null,"brand_id": string,"created_at"?: string,"embedding"?: string | null,"id"?: string,"kind": string,"product_id"?: string | null,"quote"?: string | null,"rating"?: number | null,"source"?: string,"source_url"?: string | null,"text": string,"value"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "active"?: boolean,"attribution"?: string | null,"brand_id"?: string,"created_at"?: string,"embedding"?: string | null,"id"?: string,"kind"?: string,"product_id"?: string | null,"quote"?: string | null,"rating"?: number | null,"source"?: string,"source_url"?: string | null,"text"?: string,"value"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "facts_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "facts_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "facts_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"frameworks": {
                  Row: {
                    "best_goals": (string)[],"best_platforms": (string)[],"description": string,"enabled": boolean,"example": string | null,"hook_types": (string)[],"key": string,"name": string,"slots": NonNullable<Json>,"version": number,"when_to_use": string
                  }
                  ComputedFields: never
                  Insert: {
                    "best_goals"?: (string)[],"best_platforms"?: (string)[],"description": string,"enabled"?: boolean,"example"?: string | null,"hook_types": (string)[],"key": string,"name": string,"slots": NonNullable<Json>,"version"?: number,"when_to_use": string
                  }
                  Update: {
                    "best_goals"?: (string)[],"best_platforms"?: (string)[],"description"?: string,"enabled"?: boolean,"example"?: string | null,"hook_types"?: (string)[],"key"?: string,"name"?: string,"slots"?: NonNullable<Json>,"version"?: number,"when_to_use"?: string
                  }
                  Relationships: [
                    
                  ]
                },"fx_rates": {
                  Row: {
                    "base": string,"date": string,"quote": string,"rate": number,"source": string
                  }
                  ComputedFields: never
                  Insert: {
                    "base": string,"date": string,"quote": string,"rate": number,"source": string
                  }
                  Update: {
                    "base"?: string,"date"?: string,"quote"?: string,"rate"?: number,"source"?: string
                  }
                  Relationships: [
                    
                  ]
                },"goal_platforms": {
                  Row: {
                    "base_weight": number,"best_formats": (string)[],"billing_event": string | null,"checked_at": string | null,"goal": string,"needs_app": boolean,"needs_pixel": boolean,"objective": string,"optimization": string,"params": NonNullable<Json>,"platform": string,"reason": string,"result_event": string | null,"source_url": string | null,"verified": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "base_weight"?: number,"best_formats": (string)[],"billing_event"?: string | null,"checked_at"?: string | null,"goal": string,"needs_app"?: boolean,"needs_pixel"?: boolean,"objective": string,"optimization": string,"params"?: NonNullable<Json>,"platform": string,"reason": string,"result_event"?: string | null,"source_url"?: string | null,"verified"?: boolean
                  }
                  Update: {
                    "base_weight"?: number,"best_formats"?: (string)[],"billing_event"?: string | null,"checked_at"?: string | null,"goal"?: string,"needs_app"?: boolean,"needs_pixel"?: boolean,"objective"?: string,"optimization"?: string,"params"?: NonNullable<Json>,"platform"?: string,"reason"?: string,"result_event"?: string | null,"source_url"?: string | null,"verified"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "goal_platforms_goal_fkey"
      columns: ["goal"]
isOneToOne: false
      referencedRelation: "goals"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "goal_platforms_platform_fkey"
      columns: ["platform"]
isOneToOne: false
      referencedRelation: "platforms"
      referencedColumns: ["key"]
    }
                  ]
                },"goals": {
                  Row: {
                    "action_verb": string,"cost_label": string,"description": string,"key": string,"label": string,"result_plural": string,"result_singular": string,"sort": number
                  }
                  ComputedFields: never
                  Insert: {
                    "action_verb": string,"cost_label": string,"description": string,"key": string,"label": string,"result_plural": string,"result_singular": string,"sort": number
                  }
                  Update: {
                    "action_verb"?: string,"cost_label"?: string,"description"?: string,"key"?: string,"label"?: string,"result_plural"?: string,"result_singular"?: string,"sort"?: number
                  }
                  Relationships: [
                    
                  ]
                },"industries": {
                  Row: {
                    "benchmark_key": string,"default_special_category": string | null,"key": string,"label": string,"sector": string
                  }
                  ComputedFields: never
                  Insert: {
                    "benchmark_key": string,"default_special_category"?: string | null,"key": string,"label": string,"sector": string
                  }
                  Update: {
                    "benchmark_key"?: string,"default_special_category"?: string | null,"key"?: string,"label"?: string,"sector"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "industries_sector_fkey"
      columns: ["sector"]
isOneToOne: false
      referencedRelation: "sectors"
      referencedColumns: ["key"]
    }
                  ]
                },"insight_rules": {
                  Row: {
                    "enabled": boolean,"kind": string,"label": string,"params": NonNullable<Json>,"sort": number
                  }
                  ComputedFields: never
                  Insert: {
                    "enabled"?: boolean,"kind": string,"label": string,"params": NonNullable<Json>,"sort": number
                  }
                  Update: {
                    "enabled"?: boolean,"kind"?: string,"label"?: string,"params"?: NonNullable<Json>,"sort"?: number
                  }
                  Relationships: [
                    
                  ]
                },"insights": {
                  Row: {
                    "action_label": string | null,"ad_id": string | null,"brand_id": string | null,"campaign_id": string | null,"created_at": string,"dedupe_key": string,"evidence": NonNullable<Json>,"group_id": string | null,"id": string,"kind": string,"money_at_stake": number | null,"platform": string | null,"severity": string,"source": string,"status": string,"updated_at": string,"what": string,"why": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action_label"?: string | null,"ad_id"?: string | null,"brand_id"?: string | null,"campaign_id"?: string | null,"created_at"?: string,"dedupe_key": string,"evidence"?: NonNullable<Json>,"group_id"?: string | null,"id"?: string,"kind": string,"money_at_stake"?: number | null,"platform"?: string | null,"severity"?: string,"source": string,"status"?: string,"updated_at"?: string,"what": string,"why": string,"workspace_id": string
                  }
                  Update: {
                    "action_label"?: string | null,"ad_id"?: string | null,"brand_id"?: string | null,"campaign_id"?: string | null,"created_at"?: string,"dedupe_key"?: string,"evidence"?: NonNullable<Json>,"group_id"?: string | null,"id"?: string,"kind"?: string,"money_at_stake"?: number | null,"platform"?: string | null,"severity"?: string,"source"?: string,"status"?: string,"updated_at"?: string,"what"?: string,"why"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "insights_ad_id_fkey"
      columns: ["ad_id"]
isOneToOne: false
      referencedRelation: "ads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "insights_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "insights_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "insights_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "audience_groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "insights_kind_fkey"
      columns: ["kind"]
isOneToOne: false
      referencedRelation: "insight_rules"
      referencedColumns: ["kind"]
    },{
      foreignKeyName: "insights_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"integration_cache": {
                  Row: {
                    "created_at": string,"expires_at": string | null,"key": string,"response": NonNullable<Json>,"vendor": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"expires_at"?: string | null,"key": string,"response": NonNullable<Json>,"vendor": string
                  }
                  Update: {
                    "created_at"?: string,"expires_at"?: string | null,"key"?: string,"response"?: NonNullable<Json>,"vendor"?: string
                  }
                  Relationships: [
                    
                  ]
                },"judge_grades": {
                  Row: {
                    "campaign_id": string | null,"comparisons": number,"created_at": string,"id": string,"match_rate": number | null,"matches": number,"platform": string,"round": number,"sector": string,"source": string,"weight": number,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "campaign_id"?: string | null,"comparisons": number,"created_at"?: string,"id"?: string,"match_rate"?: number | null,"matches": number,"platform": string,"round": number,"sector": string,"source": string,"weight": number,"workspace_id": string
                  }
                  Update: {
                    "campaign_id"?: string | null,"comparisons"?: number,"created_at"?: string,"id"?: string,"match_rate"?: number | null,"matches"?: number,"platform"?: string,"round"?: number,"sector"?: string,"source"?: string,"weight"?: number,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "judge_grades_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "judge_grades_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"judge_scores": {
                  Row: {
                    "ad_id": string | null,"adapter": string,"campaign_id": string,"concept_id": string | null,"confidence": number | null,"created_at": string,"group_id": string,"id": string,"rank": number,"result": NonNullable<Json>,"round": number,"score": number,"study_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_id"?: string | null,"adapter": string,"campaign_id": string,"concept_id"?: string | null,"confidence"?: number | null,"created_at"?: string,"group_id": string,"id"?: string,"rank": number,"result": NonNullable<Json>,"round": number,"score": number,"study_id": string,"workspace_id": string
                  }
                  Update: {
                    "ad_id"?: string | null,"adapter"?: string,"campaign_id"?: string,"concept_id"?: string | null,"confidence"?: number | null,"created_at"?: string,"group_id"?: string,"id"?: string,"rank"?: number,"result"?: NonNullable<Json>,"round"?: number,"score"?: number,"study_id"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "judge_scores_ad_id_fkey"
      columns: ["ad_id"]
isOneToOne: false
      referencedRelation: "ads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "judge_scores_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "judge_scores_concept_id_fkey"
      columns: ["concept_id"]
isOneToOne: false
      referencedRelation: "concepts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "judge_scores_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "audience_groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "judge_scores_study_id_fkey"
      columns: ["study_id"]
isOneToOne: false
      referencedRelation: "brox_studies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "judge_scores_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"learning_rules": {
                  Row: {
                    "key": string,"label": string,"params": NonNullable<Json>,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "key": string,"label": string,"params": NonNullable<Json>,"updated_at"?: string
                  }
                  Update: {
                    "key"?: string,"label"?: string,"params"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"lessons": {
                  Row: {
                    "audience": string | null,"branch": string,"brand_id": string,"campaign_id": string | null,"confidence": string,"created_at": string,"effect": number | null,"enabled": boolean,"evidence": NonNullable<Json>,"graph_commit": string | null,"id": string,"next_time": string | null,"platform": string | null,"retired_at": string | null,"retired_reason": string | null,"text": string,"trait": string | null,"updated_at": string,"value": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "audience"?: string | null,"branch": string,"brand_id": string,"campaign_id"?: string | null,"confidence"?: string,"created_at"?: string,"effect"?: number | null,"enabled"?: boolean,"evidence"?: NonNullable<Json>,"graph_commit"?: string | null,"id"?: string,"next_time"?: string | null,"platform"?: string | null,"retired_at"?: string | null,"retired_reason"?: string | null,"text": string,"trait"?: string | null,"updated_at"?: string,"value"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "audience"?: string | null,"branch"?: string,"brand_id"?: string,"campaign_id"?: string | null,"confidence"?: string,"created_at"?: string,"effect"?: number | null,"enabled"?: boolean,"evidence"?: NonNullable<Json>,"graph_commit"?: string | null,"id"?: string,"next_time"?: string | null,"platform"?: string | null,"retired_at"?: string | null,"retired_reason"?: string | null,"text"?: string,"trait"?: string | null,"updated_at"?: string,"value"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "lessons_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lessons_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lessons_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"memory_outbox": {
                  Row: {
                    "attempts": number,"created_at": string,"error": string | null,"id": string,"idempotency_key": string,"kind": string,"next_attempt_at": string,"payload": NonNullable<Json>,"sent_at": string | null,"seq": number,"source": string,"status": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"created_at"?: string,"error"?: string | null,"id"?: string,"idempotency_key": string,"kind": string,"next_attempt_at"?: string,"payload": NonNullable<Json>,"sent_at"?: string | null,"seq"?: never,"source": string,"status"?: string,"workspace_id": string
                  }
                  Update: {
                    "attempts"?: number,"created_at"?: string,"error"?: string | null,"id"?: string,"idempotency_key"?: string,"kind"?: string,"next_attempt_at"?: string,"payload"?: NonNullable<Json>,"sent_at"?: string | null,"seq"?: never,"source"?: string,"status"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "memory_outbox_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"metric_breakdowns_daily": {
                  Row: {
                    "ad_id": string | null,"breakdown": string,"campaign_id": string,"conversion_value_ws": number | null,"date": string,"entity_id": string,"group_id": string | null,"id": number,"impressions": number,"link_clicks": number | null,"platform": string,"results": number | null,"source": string,"spend_ws": number,"updated_at": string,"value": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_id"?: string | null,"breakdown": string,"campaign_id": string,"conversion_value_ws"?: number | null,"date": string,"entity_id": string,"group_id"?: string | null,"id"?: never,"impressions"?: number,"link_clicks"?: number | null,"platform": string,"results"?: number | null,"source": string,"spend_ws"?: number,"updated_at"?: string,"value": string,"workspace_id": string
                  }
                  Update: {
                    "ad_id"?: string | null,"breakdown"?: string,"campaign_id"?: string,"conversion_value_ws"?: number | null,"date"?: string,"entity_id"?: string,"group_id"?: string | null,"id"?: never,"impressions"?: number,"link_clicks"?: number | null,"platform"?: string,"results"?: number | null,"source"?: string,"spend_ws"?: number,"updated_at"?: string,"value"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "metric_breakdowns_daily_ad_id_fkey"
      columns: ["ad_id"]
isOneToOne: false
      referencedRelation: "ads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "metric_breakdowns_daily_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "metric_breakdowns_daily_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "platform_entities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "metric_breakdowns_daily_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "audience_groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "metric_breakdowns_daily_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"metric_catalog": {
                  Row: {
                    "better": string,"default_visible": boolean,"format": string,"formula": string | null,"key": string,"kind": string,"label": string,"meaning": string,"platform": string | null,"sort": number,"why": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "better"?: string,"default_visible"?: boolean,"format": string,"formula"?: string | null,"key": string,"kind": string,"label": string,"meaning": string,"platform"?: string | null,"sort"?: number,"why"?: string | null
                  }
                  Update: {
                    "better"?: string,"default_visible"?: boolean,"format"?: string,"formula"?: string | null,"key"?: string,"kind"?: string,"label"?: string,"meaning"?: string,"platform"?: string | null,"sort"?: number,"why"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "metric_catalog_platform_fkey"
      columns: ["platform"]
isOneToOne: false
      referencedRelation: "platforms"
      referencedColumns: ["key"]
    }
                  ]
                },"metric_map": {
                  Row: {
                    "api_version": string,"checked_at": string | null,"divisor": number,"goal": string | null,"id": string,"note": string | null,"platform": string,"source_field": string,"source_url": string | null,"target_field": string,"verified": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "api_version": string,"checked_at"?: string | null,"divisor"?: number,"goal"?: string | null,"id"?: string,"note"?: string | null,"platform": string,"source_field": string,"source_url"?: string | null,"target_field": string,"verified"?: boolean
                  }
                  Update: {
                    "api_version"?: string,"checked_at"?: string | null,"divisor"?: number,"goal"?: string | null,"id"?: string,"note"?: string | null,"platform"?: string,"source_field"?: string,"source_url"?: string | null,"target_field"?: string,"verified"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "metric_map_goal_fkey"
      columns: ["goal"]
isOneToOne: false
      referencedRelation: "goals"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "metric_map_platform_fkey"
      columns: ["platform"]
isOneToOne: false
      referencedRelation: "platforms"
      referencedColumns: ["key"]
    }
                  ]
                },"metric_pulls": {
                  Row: {
                    "campaign_id": string | null,"connection_id": string,"error": string | null,"finished_at": string | null,"id": string,"kind": string,"platform": string,"request": NonNullable<Json>,"rows": number | null,"shown_at": string | null,"since": string | null,"source": string,"started_at": string,"status": string,"until": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "campaign_id"?: string | null,"connection_id": string,"error"?: string | null,"finished_at"?: string | null,"id"?: string,"kind": string,"platform": string,"request": NonNullable<Json>,"rows"?: number | null,"shown_at"?: string | null,"since"?: string | null,"source": string,"started_at"?: string,"status"?: string,"until"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "campaign_id"?: string | null,"connection_id"?: string,"error"?: string | null,"finished_at"?: string | null,"id"?: string,"kind"?: string,"platform"?: string,"request"?: NonNullable<Json>,"rows"?: number | null,"shown_at"?: string | null,"since"?: string | null,"source"?: string,"started_at"?: string,"status"?: string,"until"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "metric_pulls_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "metric_pulls_connection_id_fkey"
      columns: ["connection_id"]
isOneToOne: false
      referencedRelation: "ad_connections"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "metric_pulls_platform_fkey"
      columns: ["platform"]
isOneToOne: false
      referencedRelation: "platforms"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "metric_pulls_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"metric_reach": {
                  Row: {
                    "campaign_id": string,"entity_id": string,"impressions": number,"platform": string,"range_key": string,"reach": number,"since": string,"source": string,"until": string,"updated_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "campaign_id": string,"entity_id": string,"impressions": number,"platform": string,"range_key": string,"reach": number,"since": string,"source": string,"until": string,"updated_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "campaign_id"?: string,"entity_id"?: string,"impressions"?: number,"platform"?: string,"range_key"?: string,"reach"?: number,"since"?: string,"source"?: string,"until"?: string,"updated_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "metric_reach_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "metric_reach_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "platform_entities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "metric_reach_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"metrics_daily": {
                  Row: {
                    "ad_id": string | null,"attribution": string,"campaign_id": string,"clicks": number | null,"connection_id": string,"conversion_value": number | null,"conversion_value_ws": number | null,"currency": string,"date": string,"engagement": number | null,"entity_id": string,"extras": NonNullable<Json>,"fx_rate": number,"group_id": string | null,"id": number,"impressions": number,"is_final": boolean,"level": string,"link_clicks": number | null,"platform": string,"reach": number | null,"results": number | null,"source": string,"spend": number,"spend_ws": number,"updated_at": string,"video_p100": number | null,"video_p25": number | null,"video_p50": number | null,"video_p75": number | null,"video_starts": number | null,"video_views_long": number | null,"video_views_short": number | null,"watch_seconds": number | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_id"?: string | null,"attribution": string,"campaign_id": string,"clicks"?: number | null,"connection_id": string,"conversion_value"?: number | null,"conversion_value_ws"?: number | null,"currency": string,"date": string,"engagement"?: number | null,"entity_id": string,"extras"?: NonNullable<Json>,"fx_rate"?: number,"group_id"?: string | null,"id"?: never,"impressions"?: number,"is_final"?: boolean,"level": string,"link_clicks"?: number | null,"platform": string,"reach"?: number | null,"results"?: number | null,"source": string,"spend"?: number,"spend_ws"?: number,"updated_at"?: string,"video_p100"?: number | null,"video_p25"?: number | null,"video_p50"?: number | null,"video_p75"?: number | null,"video_starts"?: number | null,"video_views_long"?: number | null,"video_views_short"?: number | null,"watch_seconds"?: number | null,"workspace_id": string
                  }
                  Update: {
                    "ad_id"?: string | null,"attribution"?: string,"campaign_id"?: string,"clicks"?: number | null,"connection_id"?: string,"conversion_value"?: number | null,"conversion_value_ws"?: number | null,"currency"?: string,"date"?: string,"engagement"?: number | null,"entity_id"?: string,"extras"?: NonNullable<Json>,"fx_rate"?: number,"group_id"?: string | null,"id"?: never,"impressions"?: number,"is_final"?: boolean,"level"?: string,"link_clicks"?: number | null,"platform"?: string,"reach"?: number | null,"results"?: number | null,"source"?: string,"spend"?: number,"spend_ws"?: number,"updated_at"?: string,"video_p100"?: number | null,"video_p25"?: number | null,"video_p50"?: number | null,"video_p75"?: number | null,"video_starts"?: number | null,"video_views_long"?: number | null,"video_views_short"?: number | null,"watch_seconds"?: number | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "metrics_daily_ad_id_fkey"
      columns: ["ad_id"]
isOneToOne: false
      referencedRelation: "ads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "metrics_daily_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "metrics_daily_connection_id_fkey"
      columns: ["connection_id"]
isOneToOne: false
      referencedRelation: "ad_connections"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "metrics_daily_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "platform_entities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "metrics_daily_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "audience_groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "metrics_daily_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"metrics_hourly": {
                  Row: {
                    "ad_id": string | null,"campaign_id": string,"date": string,"entity_id": string,"group_id": string | null,"hour": number,"impressions": number,"link_clicks": number | null,"platform": string,"results": number | null,"source": string,"spend_ws": number,"updated_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_id"?: string | null,"campaign_id": string,"date": string,"entity_id": string,"group_id"?: string | null,"hour": number,"impressions"?: number,"link_clicks"?: number | null,"platform": string,"results"?: number | null,"source": string,"spend_ws"?: number,"updated_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "ad_id"?: string | null,"campaign_id"?: string,"date"?: string,"entity_id"?: string,"group_id"?: string | null,"hour"?: number,"impressions"?: number,"link_clicks"?: number | null,"platform"?: string,"results"?: number | null,"source"?: string,"spend_ws"?: number,"updated_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "metrics_hourly_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "metrics_hourly_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "platform_entities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "metrics_hourly_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"metrics_raw": {
                  Row: {
                    "api_version": string,"fetched_at": string,"id": number,"platform": string,"pull_id": string,"response": NonNullable<Json>,"source": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "api_version": string,"fetched_at"?: string,"id"?: never,"platform": string,"pull_id": string,"response": NonNullable<Json>,"source": string,"workspace_id": string
                  }
                  Update: {
                    "api_version"?: string,"fetched_at"?: string,"id"?: never,"platform"?: string,"pull_id"?: string,"response"?: NonNullable<Json>,"source"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"metrics_rollup_daily": {
                  Row: {
                    "ad_id": string,"campaign_id": string,"clicks": number,"conversion_value": number,"date": string,"engagement": number,"group_id": string,"impressions": number,"is_final": boolean,"link_clicks": number,"platform": string,"results": number,"source": string,"spend": number,"updated_at": string,"video_p100": number,"video_p25": number,"video_p50": number,"video_p75": number,"video_starts": number,"video_views_long": number,"video_views_short": number,"watch_seconds": number,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_id": string,"campaign_id": string,"clicks": number,"conversion_value": number,"date": string,"engagement": number,"group_id": string,"impressions": number,"is_final": boolean,"link_clicks": number,"platform": string,"results": number,"source": string,"spend": number,"updated_at"?: string,"video_p100": number,"video_p25": number,"video_p50": number,"video_p75": number,"video_starts": number,"video_views_long": number,"video_views_short": number,"watch_seconds": number,"workspace_id": string
                  }
                  Update: {
                    "ad_id"?: string,"campaign_id"?: string,"clicks"?: number,"conversion_value"?: number,"date"?: string,"engagement"?: number,"group_id"?: string,"impressions"?: number,"is_final"?: boolean,"link_clicks"?: number,"platform"?: string,"results"?: number,"source"?: string,"spend"?: number,"updated_at"?: string,"video_p100"?: number,"video_p25"?: number,"video_p50"?: number,"video_p75"?: number,"video_starts"?: number,"video_views_long"?: number,"video_views_short"?: number,"watch_seconds"?: number,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "metrics_rollup_daily_ad_id_fkey"
      columns: ["ad_id"]
isOneToOne: false
      referencedRelation: "ads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "metrics_rollup_daily_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "metrics_rollup_daily_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "audience_groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "metrics_rollup_daily_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"model_registry": {
                  Row: {
                    "checked_at": string,"enabled": boolean,"fallback_model_id": string | null,"fallback_params": Json | null,"fallback_provider": string | null,"model_id": string,"params": NonNullable<Json>,"price": NonNullable<Json>,"provider": string,"task": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "checked_at": string,"enabled"?: boolean,"fallback_model_id"?: string | null,"fallback_params"?: Json | null,"fallback_provider"?: string | null,"model_id": string,"params"?: NonNullable<Json>,"price": NonNullable<Json>,"provider": string,"task": string,"updated_at"?: string
                  }
                  Update: {
                    "checked_at"?: string,"enabled"?: boolean,"fallback_model_id"?: string | null,"fallback_params"?: Json | null,"fallback_provider"?: string | null,"model_id"?: string,"params"?: NonNullable<Json>,"price"?: NonNullable<Json>,"provider"?: string,"task"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"notifications": {
                  Row: {
                    "body": string | null,"created_at": string,"dedupe_key": string | null,"href": string | null,"id": string,"kind": string,"read_at": string | null,"title": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"created_at"?: string,"dedupe_key"?: string | null,"href"?: string | null,"id"?: string,"kind": string,"read_at"?: string | null,"title": string,"workspace_id": string
                  }
                  Update: {
                    "body"?: string | null,"created_at"?: string,"dedupe_key"?: string | null,"href"?: string | null,"id"?: string,"kind"?: string,"read_at"?: string | null,"title"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"outcomes": {
                  Row: {
                    "ad_id": string,"benchmark_index": number | null,"campaign_id": string,"cost_per_result": number | null,"ctr": number | null,"day": number,"enough_spend": boolean,"frequency": number | null,"hook_rate": number | null,"id": string,"is_final": boolean,"platform": string,"quality_index": number,"results": number,"scored_at": string,"source": string,"spend": number,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_id": string,"benchmark_index"?: number | null,"campaign_id": string,"cost_per_result"?: number | null,"ctr"?: number | null,"day": number,"enough_spend": boolean,"frequency"?: number | null,"hook_rate"?: number | null,"id"?: string,"is_final": boolean,"platform": string,"quality_index": number,"results": number,"scored_at"?: string,"source": string,"spend": number,"workspace_id": string
                  }
                  Update: {
                    "ad_id"?: string,"benchmark_index"?: number | null,"campaign_id"?: string,"cost_per_result"?: number | null,"ctr"?: number | null,"day"?: number,"enough_spend"?: boolean,"frequency"?: number | null,"hook_rate"?: number | null,"id"?: string,"is_final"?: boolean,"platform"?: string,"quality_index"?: number,"results"?: number,"scored_at"?: string,"source"?: string,"spend"?: number,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "outcomes_ad_id_fkey"
      columns: ["ad_id"]
isOneToOne: false
      referencedRelation: "ads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "outcomes_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "outcomes_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"personas": {
                  Row: {
                    "active": boolean,"brand_id": string,"brief": NonNullable<Json>,"created_at": string,"description": string,"id": string,"name": string,"source": string,"targeting": NonNullable<Json>,"why": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"brand_id": string,"brief": NonNullable<Json>,"created_at"?: string,"description": string,"id"?: string,"name": string,"source"?: string,"targeting": NonNullable<Json>,"why"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "active"?: boolean,"brand_id"?: string,"brief"?: NonNullable<Json>,"created_at"?: string,"description"?: string,"id"?: string,"name"?: string,"source"?: string,"targeting"?: NonNullable<Json>,"why"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "personas_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "personas_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"phrases": {
                  Row: {
                    "active": boolean,"brand_id": string,"created_at": string,"embedding": string | null,"id": string,"kind": string,"persona_id": string | null,"simulated": boolean,"source_type": string,"source_url": string | null,"text": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"brand_id": string,"created_at"?: string,"embedding"?: string | null,"id"?: string,"kind": string,"persona_id"?: string | null,"simulated"?: boolean,"source_type": string,"source_url"?: string | null,"text": string,"workspace_id": string
                  }
                  Update: {
                    "active"?: boolean,"brand_id"?: string,"created_at"?: string,"embedding"?: string | null,"id"?: string,"kind"?: string,"persona_id"?: string | null,"simulated"?: boolean,"source_type"?: string,"source_url"?: string | null,"text"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "phrases_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "phrases_persona_id_fkey"
      columns: ["persona_id"]
isOneToOne: false
      referencedRelation: "personas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "phrases_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"platform_breakdowns": {
                  Row: {
                    "delay_hours": number,"key": string,"label": string,"limits": string | null,"needs_async": boolean,"platform": string,"source_field": string
                  }
                  ComputedFields: never
                  Insert: {
                    "delay_hours"?: number,"key": string,"label": string,"limits"?: string | null,"needs_async"?: boolean,"platform": string,"source_field": string
                  }
                  Update: {
                    "delay_hours"?: number,"key"?: string,"label"?: string,"limits"?: string | null,"needs_async"?: boolean,"platform"?: string,"source_field"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "platform_breakdowns_platform_fkey"
      columns: ["platform"]
isOneToOne: false
      referencedRelation: "platforms"
      referencedColumns: ["key"]
    }
                  ]
                },"platform_entities": {
                  Row: {
                    "ad_id": string | null,"bid_strategy": string | null,"campaign_id": string,"connection_id": string,"created_at": string,"daily_budget": number | null,"external_id": string,"group_id": string | null,"id": string,"is_demo": boolean,"last_synced_at": string | null,"level": string,"objective": string | null,"parent_external_id": string | null,"plain_status": string,"platform": string,"platform_status": NonNullable<Json>,"related_ids": NonNullable<Json>,"review_reason": string | null,"updated_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_id"?: string | null,"bid_strategy"?: string | null,"campaign_id": string,"connection_id": string,"created_at"?: string,"daily_budget"?: number | null,"external_id": string,"group_id"?: string | null,"id"?: string,"is_demo"?: boolean,"last_synced_at"?: string | null,"level": string,"objective"?: string | null,"parent_external_id"?: string | null,"plain_status"?: string,"platform": string,"platform_status"?: NonNullable<Json>,"related_ids"?: NonNullable<Json>,"review_reason"?: string | null,"updated_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "ad_id"?: string | null,"bid_strategy"?: string | null,"campaign_id"?: string,"connection_id"?: string,"created_at"?: string,"daily_budget"?: number | null,"external_id"?: string,"group_id"?: string | null,"id"?: string,"is_demo"?: boolean,"last_synced_at"?: string | null,"level"?: string,"objective"?: string | null,"parent_external_id"?: string | null,"plain_status"?: string,"platform"?: string,"platform_status"?: NonNullable<Json>,"related_ids"?: NonNullable<Json>,"review_reason"?: string | null,"updated_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "platform_entities_ad_id_fkey"
      columns: ["ad_id"]
isOneToOne: false
      referencedRelation: "ads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "platform_entities_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "platform_entities_connection_id_fkey"
      columns: ["connection_id"]
isOneToOne: false
      referencedRelation: "ad_connections"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "platform_entities_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "audience_groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "platform_entities_platform_fkey"
      columns: ["platform"]
isOneToOne: false
      referencedRelation: "platforms"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "platform_entities_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"platform_rules": {
                  Row: {
                    "api_version": string,"checked_at": string,"effective_from": string | null,"enabled": boolean,"field": string,"fix": string,"goal": string | null,"id": string,"kind": string,"level": string,"message": string,"params": NonNullable<Json>,"platform": string,"question": string | null,"rule_key": string,"severity": string,"source_url": string | null,"verified": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "api_version": string,"checked_at": string,"effective_from"?: string | null,"enabled"?: boolean,"field": string,"fix"?: string,"goal"?: string | null,"id"?: string,"kind": string,"level": string,"message": string,"params"?: NonNullable<Json>,"platform": string,"question"?: string | null,"rule_key": string,"severity"?: string,"source_url"?: string | null,"verified"?: boolean
                  }
                  Update: {
                    "api_version"?: string,"checked_at"?: string,"effective_from"?: string | null,"enabled"?: boolean,"field"?: string,"fix"?: string,"goal"?: string | null,"id"?: string,"kind"?: string,"level"?: string,"message"?: string,"params"?: NonNullable<Json>,"platform"?: string,"question"?: string | null,"rule_key"?: string,"severity"?: string,"source_url"?: string | null,"verified"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "platform_rules_goal_fkey"
      columns: ["goal"]
isOneToOne: false
      referencedRelation: "goals"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "platform_rules_platform_fkey"
      columns: ["platform"]
isOneToOne: false
      referencedRelation: "platforms"
      referencedColumns: ["key"]
    }
                  ]
                },"platforms": {
                  Row: {
                    "account_id_format": string,"api_hosts": (string)[],"api_version": string,"character": string,"checked_at": string,"color": string,"connection_lasts_days": number | null,"correction_window_days": number,"currency_unit_divisor": number,"default_attribution": string,"enabled": boolean,"feed_style": string,"final_after_hours": number,"key": string,"launch_order": number,"name": string,"notes": string | null,"safe_area": Json | null,"statuses": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id_format": string,"api_hosts": (string)[],"api_version": string,"character": string,"checked_at": string,"color": string,"connection_lasts_days"?: number | null,"correction_window_days": number,"currency_unit_divisor"?: number,"default_attribution": string,"enabled"?: boolean,"feed_style": string,"final_after_hours": number,"key": string,"launch_order": number,"name": string,"notes"?: string | null,"safe_area"?: Json | null,"statuses"?: NonNullable<Json>
                  }
                  Update: {
                    "account_id_format"?: string,"api_hosts"?: (string)[],"api_version"?: string,"character"?: string,"checked_at"?: string,"color"?: string,"connection_lasts_days"?: number | null,"correction_window_days"?: number,"currency_unit_divisor"?: number,"default_attribution"?: string,"enabled"?: boolean,"feed_style"?: string,"final_after_hours"?: number,"key"?: string,"launch_order"?: number,"name"?: string,"notes"?: string | null,"safe_area"?: Json | null,"statuses"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"playbooks": {
                  Row: {
                    "angles": NonNullable<Json>,"enabled": boolean,"formats": NonNullable<Json>,"key": string,"label": string,"match": NonNullable<Json>,"pitfalls": (string)[],"proof_to_find": (string)[],"seasonality": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "angles": NonNullable<Json>,"enabled"?: boolean,"formats": NonNullable<Json>,"key": string,"label": string,"match": NonNullable<Json>,"pitfalls": (string)[],"proof_to_find": (string)[],"seasonality"?: NonNullable<Json>
                  }
                  Update: {
                    "angles"?: NonNullable<Json>,"enabled"?: boolean,"formats"?: NonNullable<Json>,"key"?: string,"label"?: string,"match"?: NonNullable<Json>,"pitfalls"?: (string)[],"proof_to_find"?: (string)[],"seasonality"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"products": {
                  Row: {
                    "active": boolean,"best_seller": boolean,"brand_id": string,"category": string | null,"created_at": string,"currency": string | null,"description": string | null,"id": string,"kind": string,"meta": NonNullable<Json>,"name": string,"price": number | null,"price_text": string | null,"url": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"best_seller"?: boolean,"brand_id": string,"category"?: string | null,"created_at"?: string,"currency"?: string | null,"description"?: string | null,"id"?: string,"kind"?: string,"meta"?: NonNullable<Json>,"name": string,"price"?: number | null,"price_text"?: string | null,"url"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "active"?: boolean,"best_seller"?: boolean,"brand_id"?: string,"category"?: string | null,"created_at"?: string,"currency"?: string | null,"description"?: string | null,"id"?: string,"kind"?: string,"meta"?: NonNullable<Json>,"name"?: string,"price"?: number | null,"price_text"?: string | null,"url"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "products_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "products_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"email": string | null,"full_name": string | null,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email"?: string | null,"full_name"?: string | null,"id": string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string | null,"full_name"?: string | null,"id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"progress_events": {
                  Row: {
                    "created_at": string,"detail": NonNullable<Json>,"id": number,"label": string,"status": string,"step": string,"subject_id": string,"subject_type": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"detail"?: NonNullable<Json>,"id"?: never,"label": string,"status"?: string,"step": string,"subject_id": string,"subject_type": string,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"detail"?: NonNullable<Json>,"id"?: never,"label"?: string,"status"?: string,"step"?: string,"subject_id"?: string,"subject_type"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "progress_events_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"prompt_templates": {
                  Row: {
                    "active": boolean,"created_at": string,"id": string,"key": string,"notes": string | null,"system": string,"task": string,"template": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"id"?: string,"key": string,"notes"?: string | null,"system": string,"task": string,"template": string,"version"?: number
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"id"?: string,"key"?: string,"notes"?: string | null,"system"?: string,"task"?: string,"template"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "prompt_templates_task_fkey"
      columns: ["task"]
isOneToOne: false
      referencedRelation: "model_registry"
      referencedColumns: ["task"]
    }
                  ]
                },"publish_runs": {
                  Row: {
                    "ad_ids": (string)[],"campaign_id": string,"finished_at": string | null,"id": string,"platforms": (string)[],"preflight": Json | null,"rejection": Json | null,"requested_by": string | null,"started_at": string,"status": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_ids": (string)[],"campaign_id": string,"finished_at"?: string | null,"id"?: string,"platforms": (string)[],"preflight"?: Json | null,"rejection"?: Json | null,"requested_by"?: string | null,"started_at"?: string,"status"?: string,"workspace_id": string
                  }
                  Update: {
                    "ad_ids"?: (string)[],"campaign_id"?: string,"finished_at"?: string | null,"id"?: string,"platforms"?: (string)[],"preflight"?: Json | null,"rejection"?: Json | null,"requested_by"?: string | null,"started_at"?: string,"status"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "publish_runs_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "publish_runs_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"publish_steps": {
                  Row: {
                    "ad_id": string | null,"attempt": number,"auto_fix": Json | null,"campaign_id": string,"created_at": string,"entity_id": string | null,"error_plain": string | null,"error_raw": Json | null,"external_id": string | null,"fingerprint": string | null,"finished_at": string | null,"group_id": string | null,"id": string,"kind": string,"label": string,"level": string | null,"method": string | null,"plain_status": string | null,"platform": string,"platform_status": string | null,"request": Json | null,"response": Json | null,"run_id": string,"seq": number,"started_at": string | null,"status": string,"step_key": string | null,"url": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_id"?: string | null,"attempt"?: number,"auto_fix"?: Json | null,"campaign_id": string,"created_at"?: string,"entity_id"?: string | null,"error_plain"?: string | null,"error_raw"?: Json | null,"external_id"?: string | null,"fingerprint"?: string | null,"finished_at"?: string | null,"group_id"?: string | null,"id"?: string,"kind": string,"label": string,"level"?: string | null,"method"?: string | null,"plain_status"?: string | null,"platform": string,"platform_status"?: string | null,"request"?: Json | null,"response"?: Json | null,"run_id": string,"seq": number,"started_at"?: string | null,"status"?: string,"step_key"?: string | null,"url"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "ad_id"?: string | null,"attempt"?: number,"auto_fix"?: Json | null,"campaign_id"?: string,"created_at"?: string,"entity_id"?: string | null,"error_plain"?: string | null,"error_raw"?: Json | null,"external_id"?: string | null,"fingerprint"?: string | null,"finished_at"?: string | null,"group_id"?: string | null,"id"?: string,"kind"?: string,"label"?: string,"level"?: string | null,"method"?: string | null,"plain_status"?: string | null,"platform"?: string,"platform_status"?: string | null,"request"?: Json | null,"response"?: Json | null,"run_id"?: string,"seq"?: number,"started_at"?: string | null,"status"?: string,"step_key"?: string | null,"url"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "publish_steps_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "publish_steps_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "platform_entities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "publish_steps_platform_fkey"
      columns: ["platform"]
isOneToOne: false
      referencedRelation: "platforms"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "publish_steps_run_id_fkey"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "publish_runs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "publish_steps_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"rate_limits": {
                  Row: {
                    "key": string,"used": number,"window_ends_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "key": string,"used"?: number,"window_ends_at": string
                  }
                  Update: {
                    "key"?: string,"used"?: number,"window_ends_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"report_limits": {
                  Row: {
                    "calls": number,"checked_at": string,"granularity": string,"max_days": number | null,"max_ids": number | null,"note": string | null,"per_seconds": number,"platform": string,"verified": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "calls": number,"checked_at": string,"granularity": string,"max_days"?: number | null,"max_ids"?: number | null,"note"?: string | null,"per_seconds": number,"platform": string,"verified"?: boolean
                  }
                  Update: {
                    "calls"?: number,"checked_at"?: string,"granularity"?: string,"max_days"?: number | null,"max_ids"?: number | null,"note"?: string | null,"per_seconds"?: number,"platform"?: string,"verified"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "report_limits_platform_fkey"
      columns: ["platform"]
isOneToOne: false
      referencedRelation: "platforms"
      referencedColumns: ["key"]
    }
                  ]
                },"result_labels": {
                  Row: {
                    "ad_id": string,"campaign_id": string,"label": string,"updated_at": string,"why": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_id": string,"campaign_id": string,"label": string,"updated_at"?: string,"why": string,"workspace_id": string
                  }
                  Update: {
                    "ad_id"?: string,"campaign_id"?: string,"label"?: string,"updated_at"?: string,"why"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "result_labels_ad_id_fkey"
      columns: ["ad_id"]
isOneToOne: true
      referencedRelation: "ads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "result_labels_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "result_labels_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"sectors": {
                  Row: {
                    "brox_prior": number,"brox_prior_source": string,"key": string,"label": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brox_prior": number,"brox_prior_source": string,"key": string,"label": string
                  }
                  Update: {
                    "brox_prior"?: number,"brox_prior_source"?: string,"key"?: string,"label"?: string
                  }
                  Relationships: [
                    
                  ]
                },"setup_guides": {
                  Row: {
                    "checked_at": string,"gotchas": NonNullable<Json>,"intro": string,"minutes": number,"permissions": NonNullable<Json>,"platform": string,"questions": NonNullable<Json>,"steps": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "checked_at": string,"gotchas"?: NonNullable<Json>,"intro": string,"minutes": number,"permissions"?: NonNullable<Json>,"platform": string,"questions"?: NonNullable<Json>,"steps": NonNullable<Json>
                  }
                  Update: {
                    "checked_at"?: string,"gotchas"?: NonNullable<Json>,"intro"?: string,"minutes"?: number,"permissions"?: NonNullable<Json>,"platform"?: string,"questions"?: NonNullable<Json>,"steps"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "setup_guides_platform_fkey"
      columns: ["platform"]
isOneToOne: true
      referencedRelation: "platforms"
      referencedColumns: ["key"]
    }
                  ]
                },"setup_progress": {
                  Row: {
                    "answers": NonNullable<Json>,"done_steps": (string)[],"platform": string,"skipped": boolean,"updated_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answers"?: NonNullable<Json>,"done_steps"?: (string)[],"platform": string,"skipped"?: boolean,"updated_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "answers"?: NonNullable<Json>,"done_steps"?: (string)[],"platform"?: string,"skipped"?: boolean,"updated_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "setup_progress_platform_fkey"
      columns: ["platform"]
isOneToOne: false
      referencedRelation: "platforms"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "setup_progress_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"signup_settings": {
                  Row: {
                    "allowed_emails": (string)[],"id": boolean,"max_invites_per_workspace": number,"mode": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "allowed_emails"?: (string)[],"id"?: boolean,"max_invites_per_workspace"?: number,"mode"?: string,"updated_at"?: string
                  }
                  Update: {
                    "allowed_emails"?: (string)[],"id"?: boolean,"max_invites_per_workspace"?: number,"mode"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"sim_ads": {
                  Row: {
                    "ad_id": string,"appeal": number,"components": NonNullable<Json>,"created_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_id": string,"appeal": number,"components": NonNullable<Json>,"created_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "ad_id"?: string,"appeal"?: number,"components"?: NonNullable<Json>,"created_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sim_ads_ad_id_fkey"
      columns: ["ad_id"]
isOneToOne: true
      referencedRelation: "ads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sim_ads_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"sim_groups": {
                  Row: {
                    "audience": NonNullable<Json>,"campaign_id": string,"campaign_key": string,"created_at": string,"group_id": string,"group_key": string,"profile": NonNullable<Json>,"seed": number,"targeting": NonNullable<Json>,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "audience": NonNullable<Json>,"campaign_id": string,"campaign_key": string,"created_at"?: string,"group_id": string,"group_key": string,"profile": NonNullable<Json>,"seed": number,"targeting": NonNullable<Json>,"workspace_id": string
                  }
                  Update: {
                    "audience"?: NonNullable<Json>,"campaign_id"?: string,"campaign_key"?: string,"created_at"?: string,"group_id"?: string,"group_key"?: string,"profile"?: NonNullable<Json>,"seed"?: number,"targeting"?: NonNullable<Json>,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sim_groups_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sim_groups_group_id_fkey"
      columns: ["group_id"]
isOneToOne: true
      referencedRelation: "audience_groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sim_groups_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"site_results_daily": {
                  Row: {
                    "ad_id": string,"campaign_id": string,"date": string,"platform": string,"results": number,"source": string,"visits": number,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_id": string,"campaign_id": string,"date": string,"platform": string,"results"?: number,"source": string,"visits"?: number,"workspace_id": string
                  }
                  Update: {
                    "ad_id"?: string,"campaign_id"?: string,"date"?: string,"platform"?: string,"results"?: number,"source"?: string,"visits"?: number,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "site_results_daily_ad_id_fkey"
      columns: ["ad_id"]
isOneToOne: false
      referencedRelation: "ads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "site_results_daily_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "site_results_daily_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"special_categories": {
                  Row: {
                    "checked_at": string | null,"description": string,"key": string,"label": string,"limits": NonNullable<Json>,"platform_values": NonNullable<Json>,"source_url": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "checked_at"?: string | null,"description": string,"key": string,"label": string,"limits"?: NonNullable<Json>,"platform_values"?: NonNullable<Json>,"source_url"?: string | null
                  }
                  Update: {
                    "checked_at"?: string | null,"description"?: string,"key"?: string,"label"?: string,"limits"?: NonNullable<Json>,"platform_values"?: NonNullable<Json>,"source_url"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"suggested_actions": {
                  Row: {
                    "applied_at": string | null,"applied_by": string | null,"applied_user": string | null,"campaign_id": string | null,"created_at": string,"error": string | null,"id": string,"insight_id": string | null,"label": string,"moves_money": boolean,"payload": NonNullable<Json>,"reason": string | null,"status": string,"undo": Json | null,"undone_at": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "applied_at"?: string | null,"applied_by"?: string | null,"applied_user"?: string | null,"campaign_id"?: string | null,"created_at"?: string,"error"?: string | null,"id"?: string,"insight_id"?: string | null,"label": string,"moves_money"?: boolean,"payload": NonNullable<Json>,"reason"?: string | null,"status"?: string,"undo"?: Json | null,"undone_at"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "applied_at"?: string | null,"applied_by"?: string | null,"applied_user"?: string | null,"campaign_id"?: string | null,"created_at"?: string,"error"?: string | null,"id"?: string,"insight_id"?: string | null,"label"?: string,"moves_money"?: boolean,"payload"?: NonNullable<Json>,"reason"?: string | null,"status"?: string,"undo"?: Json | null,"undone_at"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "suggested_actions_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "suggested_actions_insight_id_fkey"
      columns: ["insight_id"]
isOneToOne: false
      referencedRelation: "insights"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "suggested_actions_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_costs": {
                  Row: {
                    "ad_id": string | null,"cached": boolean,"campaign_id": string | null,"cost_usd": number,"created_at": string,"error": string | null,"id": number,"latency_ms": number | null,"model_id": string | null,"ok": boolean,"task": string | null,"units": NonNullable<Json>,"vendor": string,"workspace_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_id"?: string | null,"cached"?: boolean,"campaign_id"?: string | null,"cost_usd"?: number,"created_at"?: string,"error"?: string | null,"id"?: never,"latency_ms"?: number | null,"model_id"?: string | null,"ok"?: boolean,"task"?: string | null,"units"?: NonNullable<Json>,"vendor": string,"workspace_id"?: string | null
                  }
                  Update: {
                    "ad_id"?: string | null,"cached"?: boolean,"campaign_id"?: string | null,"cost_usd"?: number,"created_at"?: string,"error"?: string | null,"id"?: never,"latency_ms"?: number | null,"model_id"?: string | null,"ok"?: boolean,"task"?: string | null,"units"?: NonNullable<Json>,"vendor"?: string,"workspace_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_costs_ad_id_fkey"
      columns: ["ad_id"]
isOneToOne: false
      referencedRelation: "ads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_costs_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_costs_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"web_pages": {
                  Row: {
                    "brand_id": string,"competitor_id": string | null,"content_hash": string | null,"fetched_at": string,"id": string,"kind": string,"markdown": string | null,"screenshot_path": string | null,"summary": string | null,"title": string | null,"url": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"competitor_id"?: string | null,"content_hash"?: string | null,"fetched_at"?: string,"id"?: string,"kind"?: string,"markdown"?: string | null,"screenshot_path"?: string | null,"summary"?: string | null,"title"?: string | null,"url": string,"workspace_id": string
                  }
                  Update: {
                    "brand_id"?: string,"competitor_id"?: string | null,"content_hash"?: string | null,"fetched_at"?: string,"id"?: string,"kind"?: string,"markdown"?: string | null,"screenshot_path"?: string | null,"summary"?: string | null,"title"?: string | null,"url"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "web_pages_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "web_pages_competitor_id_fkey"
      columns: ["competitor_id"]
isOneToOne: false
      referencedRelation: "competitors"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "web_pages_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"webhook_events": {
                  Row: {
                    "event_id": string,"payload": NonNullable<Json>,"provider": string,"received_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "event_id": string,"payload"?: NonNullable<Json>,"provider": string,"received_at"?: string
                  }
                  Update: {
                    "event_id"?: string,"payload"?: NonNullable<Json>,"provider"?: string,"received_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"workspace_invites": {
                  Row: {
                    "created_at": string,"created_by": string | null,"email": string,"expires_at": string,"id": string,"revoked_at": string | null,"role": string | null,"token_hash": string,"used_at": string | null,"used_by": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"email": string,"expires_at"?: string,"id"?: string,"revoked_at"?: string | null,"role"?: string | null,"token_hash": string,"used_at"?: string | null,"used_by"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"email"?: string,"expires_at"?: string,"id"?: string,"revoked_at"?: string | null,"role"?: string | null,"token_hash"?: string,"used_at"?: string | null,"used_by"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspace_invites_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"workspace_members": {
                  Row: {
                    "created_at": string,"role": string,"user_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"role"?: string,"user_id": string,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"role"?: string,"user_id"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspace_members_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"workspaces": {
                  Row: {
                    "ads_mode": string | null,"autopilot": NonNullable<Json>,"created_at": string,"created_by": string | null,"currency": string,"id": string,"judge_adapter": string,"memory_branch": string,"monthly_generation_cap_usd": number,"name": string,"platform_modes": NonNullable<Json>,"settings": NonNullable<Json>,"timezone": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ads_mode"?: string | null,"autopilot"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"id"?: string,"judge_adapter"?: string,"memory_branch"?: string,"monthly_generation_cap_usd"?: number,"name": string,"platform_modes"?: NonNullable<Json>,"settings"?: NonNullable<Json>,"timezone"?: string,"updated_at"?: string
                  }
                  Update: {
                    "ads_mode"?: string | null,"autopilot"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"id"?: string,"judge_adapter"?: string,"memory_branch"?: string,"monthly_generation_cap_usd"?: number,"name"?: string,"platform_modes"?: NonNullable<Json>,"settings"?: NonNullable<Json>,"timezone"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "activate_prompt_version":
{ Args: { "p_key": string,"p_version": number }; Returns: boolean
                           },
"billed_spend_query":
{ Args: { "p_ad"?: string,"p_campaigns"?: (string)[],"p_dims": (string)[],"p_group"?: string,"p_platforms"?: (string)[],"p_since": string,"p_source": string,"p_until": string,"p_workspace": string }; Returns: {
              "ad_id": string,"campaign_id": string,"currency": string,"group_id": string,"platform": string,"spend": number
            }[]
                           },
"breakdowns_query":
{ Args: { "p_ad"?: string,"p_by_group"?: boolean,"p_campaigns"?: (string)[],"p_group"?: string,"p_platforms"?: (string)[],"p_since": string,"p_source": string,"p_until": string,"p_workspace": string }; Returns: {
              "breakdown": string,"campaign_id": string,"conversion_value": number,"group_id": string,"impressions": number,"link_clicks": number,"platform": string,"results": number,"spend": number,"value": string
            }[]
                           },
"campaigns_changed_since":
{ Args: { "p_since": string,"p_workspace": string }; Returns: string[]
                           },
"change_member":
{ Args: { "p_role": string,"p_user": string,"p_workspace": string }; Returns: string
                           },
"check_signup":
{ Args: { "p_email": string,"p_token_hash"?: string }; Returns: {
              "invited": boolean,"listed": boolean,"open": boolean
            }[]
                           },
"claim_memory_outbox":
{ Args: { "p_lease_seconds"?: number,"p_limit"?: number,"p_workspace"?: string }; Returns: {
              "attempts": number,
"created_at": string,
"error": string | null,
"id": string,
"idempotency_key": string,
"kind": string,
"next_attempt_at": string,
"payload": NonNullable<Json>,
"sent_at": string | null,
"seq": number,
"source": string,
"status": string,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "memory_outbox"
        isOneToOne: false
        isSetofReturn: true
      } },
"create_first_workspace":
{ Args: { "p_currency": string,"p_name": string,"p_settings"?: Json,"p_timezone": string,"p_user": string }; Returns: string
                           },
"create_workspace_invite":
{ Args: { "p_actor": string,"p_email": string,"p_role": string,"p_token_hash": string,"p_workspace": string }; Returns: string
                           },
"demo_clock_start":
{ Args: { "p_campaign"?: string,"p_days": number,"p_run": string,"p_seconds": number,"p_ticks": number,"p_workspace": string }; Returns: Json
                           },
"demo_clock_stop":
{ Args: { "p_run"?: string,"p_status": string,"p_workspace": string }; Returns: string
                           },
"demo_clock_tick":
{ Args: { "p_run": string,"p_tick": number,"p_workspace": string }; Returns: Json
                           },
"demo_now":
{ Args: { "p_workspace": string }; Returns: string
                           },
"demo_reset":
{ Args: { "p_keep_connections"?: boolean,"p_keep_scan"?: boolean,"p_workspace": string }; Returns: Json
                           },
"extras_query":
{ Args: { "p_ad"?: string,"p_campaigns"?: (string)[],"p_dims": (string)[],"p_group"?: string,"p_platform": string,"p_since": string,"p_source": string,"p_until": string,"p_workspace": string }; Returns: {
              "ad_id": string,"campaign_id": string,"group_id": string,"impressions": number,"key": string,"latest": string,"total": number,"weighted": number
            }[]
                           },
"finalise_metrics":
{ Args: { "p_before": string,"p_platform": string,"p_workspace": string }; Returns: number
                           },
"framework_results":
{ Args: { "p_brand"?: string,"p_source": string,"p_workspace": string }; Returns: {
              "ads": number,"avg_index": number,"framework": string,"goal": string,"wins": number
            }[]
                           },
"generation_spend":
{ Args: { "p_campaign"?: string,"p_workspace": string }; Returns: {
              "campaign_total": number,"workspace_month": number
            }[]
                           },
"hourly_query":
{ Args: { "p_ad"?: string,"p_campaigns"?: (string)[],"p_group"?: string,"p_platforms"?: (string)[],"p_since": string,"p_source": string,"p_until": string,"p_workspace": string }; Returns: {
              "date": string,"hour": number,"impressions": number,"link_clicks": number,"platform": string,"results": number,"spend": number
            }[]
                           },
"latest_pulls":
{ Args: { "p_source": string,"p_workspace": string }; Returns: {
              "attribution": string,"error": string,"finished_at": string,"kind": string,"platform": string,"started_at": string,"status": string,"until": string
            }[]
                           },
"match_ads":
{ Args: { "p_brand": string,"p_embedding": string,"p_limit"?: number,"p_source"?: string }; Returns: {
              "ad_id": string,"quality_index": number,"similarity": number
            }[]
                           },
"metrics_query":
{ Args: { "p_ad"?: string,"p_campaigns"?: (string)[],"p_dims": (string)[],"p_format"?: string,"p_goal"?: string,"p_group"?: string,"p_platforms"?: (string)[],"p_since": string,"p_source": string,"p_until": string,"p_workspace": string }; Returns: {
              "ad_id": string,"campaign_id": string,"clicks": number,"conversion_value": number,"date": string,"engagement": number,"group_id": string,"impressions": number,"is_final": boolean,"link_clicks": number,"platform": string,"results": number,"spend": number,"video_p100": number,"video_p25": number,"video_p50": number,"video_p75": number,"video_starts": number,"video_views_long": number,"video_views_short": number,"watch_seconds": number
            }[]
                           },
"outbox_health":
{ Args: Record<PropertyKey, never>; Returns: {
              "done": number,"failed": number,"last_error": string,"last_sent": string,"oldest_pending": string,"pending": number,"workspace_id": string
            }[]
                           },
"pipeline_subjects":
{ Args: { "p_limit"?: number,"p_since": string,"p_workspace"?: string }; Returns: {
              "events": number,"failed": number,"last_at": string,"started_at": string,"subject_id": string,"subject_type": string,"workspace_id": string
            }[]
                           },
"publish_set_rejection":
{ Args: { "p_ad": string,"p_expect"?: string,"p_platform": string,"p_run": string,"p_value": Json }; Returns: boolean
                           },
"read_connection_secret":
{ Args: { "p_connection": string }; Returns: string
                           },
"refresh_breakdown_rollups":
{ Args: { "p_campaign_ids": (string)[],"p_since": string,"p_until": string }; Returns: number
                           },
"refresh_rollups":
{ Args: { "p_campaign_ids": (string)[],"p_since": string,"p_until": string }; Returns: number
                           },
"save_campaign_plan":
{ Args: { "p_allocations": Json,"p_campaign": string,"p_groups": Json,"p_platforms": Json,"p_seen": string,"p_statuses": (string)[],"p_values": Json,"p_workspace": string }; Returns: Json
                           },
"save_prompt_version":
{ Args: { "p_activate": boolean,"p_key": string,"p_notes": string,"p_system": string,"p_template": string }; Returns: {
              "active": boolean,
"created_at": string,
"id": string,
"key": string,
"notes": string | null,
"system": string,
"task": string,
"template": string,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "prompt_templates"
        isOneToOne: true
        isSetofReturn: false
      } },
"site_results_query":
{ Args: { "p_ads"?: (string)[],"p_campaigns"?: (string)[],"p_platforms"?: (string)[],"p_since": string,"p_source": string,"p_until": string,"p_workspace": string }; Returns: {
              "platform": string,"results": number,"visits": number
            }[]
                           },
"store_connection_secret":
{ Args: { "p_connection": string,"p_secret": string }; Returns: string
                           },
"take_rate_limit":
{ Args: { "p_key": string,"p_limit": number,"p_window_seconds": number }; Returns: {
              "allowed": boolean,"remaining": number,"resets_at": string
            }[]
                           },
"usage_summary":
{ Args: { "p_by": (string)[],"p_since": string,"p_until": string,"p_workspace"?: string }; Returns: {
              "avg_latency_ms": number,"cached": number,"calls": number,"campaign_id": string,"cost_usd": number,"day": string,"failed": number,"model_id": string,"task": string,"vendor": string,"workspace_id": string
            }[]
                           },
"workspace_files":
{ Args: { "p_workspace": string }; Returns: string[]
                           },
"write_with_outbox":
{ Args: { "p_outbox": Json,"p_writes": Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
