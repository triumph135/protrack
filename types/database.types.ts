export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export interface Database {
  public: {
    Tables: {
      attachments: {
        Row: {
          id: string
          tenant_id: string
          entity_type: string
          entity_id: string
          file_name: string
          file_size: number
          file_type: string
          storage_path: string
          uploaded_by: string | null
          description: string | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          tenant_id: string
          entity_type: string
          entity_id: string
          file_name: string
          file_size: number
          file_type: string
          storage_path: string
          uploaded_by?: string | null
          description?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          tenant_id?: string
          entity_type?: string
          entity_id?: string
          file_name?: string
          file_size?: number
          file_type?: string
          storage_path?: string
          uploaded_by?: string | null
          description?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
      }
      audit_logs: {
        Row: {
          id: string
          tenant_id: string | null
          user_id: string | null
          action: string
          resource: string | null
          resource_id: string | null
          ip_address: string | null
          user_agent: string | null
          success: boolean | null
          error_message: string | null
          metadata: Json | null
          created_at: string | null
        }
        Insert: {
          id?: string
          tenant_id?: string | null
          user_id?: string | null
          action: string
          resource?: string | null
          resource_id?: string | null
          ip_address?: string | null
          user_agent?: string | null
          success?: boolean | null
          error_message?: string | null
          metadata?: Json | null
          created_at?: string | null
        }
        Update: {
          id?: string
          tenant_id?: string | null
          user_id?: string | null
          action?: string
          resource?: string | null
          resource_id?: string | null
          ip_address?: string | null
          user_agent?: string | null
          success?: boolean | null
          error_message?: string | null
          metadata?: Json | null
          created_at?: string | null
        }
      }
      cap_lease_costs: {
        Row: {
          id: string
          project_id: string
          date: string
          vendor: string
          invoice_number: string
          cost: number
          in_system: boolean | null
          created_by: string | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          project_id: string
          date: string
          vendor: string
          invoice_number: string
          cost: number
          in_system?: boolean | null
          created_by?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          project_id?: string
          date?: string
          vendor?: string
          invoice_number?: string
          cost?: number
          in_system?: boolean | null
          created_by?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
      }
      change_orders: {
        Row: {
          id: string
          project_id: string
          tenant_id: string
          name: string
          description: string | null
          additional_contract_value: number | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          project_id: string
          tenant_id: string
          name: string
          description?: string | null
          additional_contract_value?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          project_id?: string
          tenant_id?: string
          name?: string
          description?: string | null
          additional_contract_value?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
      }
      customer_invoices: {
        Row: {
          id: string
          tenant_id: string
          project_id: string
          invoice_number: string
          amount: number
          amount_collected: number
          date_billed: string
          created_at: string | null
          updated_at: string | null
          change_order_id: string | null
          reversal_of_id: string | null
          reversed_at: string | null
          reversal_reason: string | null
        }
        Insert: {
          id?: string
          tenant_id: string
          project_id: string
          invoice_number: string
          amount: number
          amount_collected?: number
          date_billed: string
          created_at?: string | null
          updated_at?: string | null
          change_order_id?: string | null
          reversal_of_id?: string | null
          reversed_at?: string | null
          reversal_reason?: string | null
        }
        Update: {
          id?: string
          tenant_id?: string
          project_id?: string
          invoice_number?: string
          amount?: number
          amount_collected?: number
          date_billed?: string
          created_at?: string | null
          updated_at?: string | null
          change_order_id?: string | null
          reversal_of_id?: string | null
          reversed_at?: string | null
          reversal_reason?: string | null
        }
      }
      employees: {
        Row: {
          id: string
          tenant_id: string
          name: string
          standard_rate: number
          ot_rate: number
          dt_rate: number
          created_at: string | null
          updated_at: string | null
          project_id: string | null
          mob: number | null
          mob_rate: number | null
          job_role: string | null
        }
        Insert: {
          id?: string
          tenant_id: string
          name: string
          standard_rate: number
          ot_rate: number
          dt_rate: number
          created_at?: string | null
          updated_at?: string | null
          project_id?: string | null
          mob?: number | null
          mob_rate?: number | null
          job_role?: string | null
        }
        Update: {
          id?: string
          tenant_id?: string
          name?: string
          standard_rate?: number
          ot_rate?: number
          dt_rate?: number
          created_at?: string | null
          updated_at?: string | null
          project_id?: string | null
          mob?: number | null
          mob_rate?: number | null
          job_role?: string | null
        }
      }
      projects: {
        Row: {
          id: string
          tenant_id: string
          jobNumber: string
          jobName: string
          customer: string
          fieldShopBoth: string | null
          totalContractValue: number | null
          status: string | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          tenant_id: string
          jobNumber: string
          jobName: string
          customer: string
          fieldShopBoth?: string | null
          totalContractValue?: number | null
          status?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          tenant_id?: string
          jobNumber?: string
          jobName?: string
          customer?: string
          fieldShopBoth?: string | null
          totalContractValue?: number | null
          status?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
      }
      project_budgets: {
        Row: {
          id: string
          tenant_id: string
          project_id: string
          material_budget: number | null
          labor_budget: number | null
          equipment_budget: number | null
          subcontractor_budget: number | null
          others_budget: number | null
          cap_leases_budget: number | null
          consumable_budget: number | null
          created_at: string | null
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          id?: string
          tenant_id: string
          project_id: string
          material_budget?: number | null
          labor_budget?: number | null
          equipment_budget?: number | null
          subcontractor_budget?: number | null
          others_budget?: number | null
          cap_leases_budget?: number | null
          consumable_budget?: number | null
          created_at?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          id?: string
          tenant_id?: string
          project_id?: string
          material_budget?: number | null
          labor_budget?: number | null
          equipment_budget?: number | null
          subcontractor_budget?: number | null
          others_budget?: number | null
          cap_leases_budget?: number | null
          consumable_budget?: number | null
          created_at?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
      }
      project_costs: {
        Row: {
          id: string
          tenant_id: string
          project_id: string
          category: string
          category_id: string | null
          custom_fields: Json
          date: string
          cost: number | null
          vendor: string | null
          invoice_number: string | null
          in_system: boolean | null
          employee_name: string | null
          st_hours: number | null
          st_rate: number | null
          ot_hours: number | null
          ot_rate: number | null
          dt_hours: number | null
          dt_rate: number | null
          per_diem: number | null
          subcontractor_name: string | null
          created_at: string | null
          updated_at: string | null
          description: string | null
          change_order_id: string | null
          employee_id: string | null
          mob: number | null
          mob_qty: number | null
          mob_rate: number | null
          reversal_of_id: string | null
          reversed_at: string | null
          reversal_reason: string | null
        }
        Insert: {
          id?: string
          tenant_id: string
          project_id: string
          category?: string
          category_id?: string | null
          custom_fields?: Json
          date: string
          cost?: number | null
          vendor?: string | null
          invoice_number?: string | null
          in_system?: boolean | null
          employee_name?: string | null
          st_hours?: number | null
          st_rate?: number | null
          ot_hours?: number | null
          ot_rate?: number | null
          dt_hours?: number | null
          dt_rate?: number | null
          per_diem?: number | null
          subcontractor_name?: string | null
          created_at?: string | null
          updated_at?: string | null
          description?: string | null
          change_order_id?: string | null
          employee_id?: string | null
          mob?: number | null
          mob_qty?: number | null
          mob_rate?: number | null
          reversal_of_id?: string | null
          reversed_at?: string | null
          reversal_reason?: string | null
        }
        Update: {
          id?: string
          tenant_id?: string
          project_id?: string
          category?: string
          category_id?: string | null
          custom_fields?: Json
          date?: string
          cost?: number | null
          vendor?: string | null
          invoice_number?: string | null
          in_system?: boolean | null
          employee_name?: string | null
          st_hours?: number | null
          st_rate?: number | null
          ot_hours?: number | null
          ot_rate?: number | null
          dt_hours?: number | null
          dt_rate?: number | null
          per_diem?: number | null
          subcontractor_name?: string | null
          created_at?: string | null
          updated_at?: string | null
          description?: string | null
          change_order_id?: string | null
          employee_id?: string | null
          mob?: number | null
          mob_qty?: number | null
          mob_rate?: number | null
          reversal_of_id?: string | null
          reversed_at?: string | null
          reversal_reason?: string | null
        }
      }
      user_invitations: {
        Row: {
          id: string
          tenant_id: string
          email: string | null
          role: string
          permissions: Json | null
          invited_by: string | null
          invitation_token: string
          status: string
          expires_at: string
          created_at: string
          updated_at: string | null
          invite_type: string
          max_uses: number | null
          use_count: number
          accepted_by: string | null
          accepted_at: string | null
          revoked_at: string | null
          last_sent_at: string | null
          send_count: number
        }
        Insert: {
          id?: string
          tenant_id: string
          email?: string | null
          role: string
          permissions?: Json | null
          invited_by?: string | null
          invitation_token?: string
          status?: string
          expires_at?: string
          created_at?: string
          updated_at?: string | null
          invite_type?: string
          max_uses?: number | null
          use_count?: number
          accepted_by?: string | null
          accepted_at?: string | null
          revoked_at?: string | null
          last_sent_at?: string | null
          send_count?: number
        }
        Update: {
          id?: string
          tenant_id?: string
          email?: string | null
          role?: string
          permissions?: Json | null
          invited_by?: string | null
          invitation_token?: string
          status?: string
          expires_at?: string
          created_at?: string
          updated_at?: string | null
          invite_type?: string
          max_uses?: number | null
          use_count?: number
          accepted_by?: string | null
          accepted_at?: string | null
          revoked_at?: string | null
          last_sent_at?: string | null
          send_count?: number
        }
      }
      cost_categories: {
        Row: {
          id: string
          tenant_id: string
          builtin_key: string | null
          name: string
          kind: string
          parent_id: string | null
          sort_order: number
          is_hidden: boolean
          is_builtin: boolean
          gl_code: string | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          tenant_id: string
          builtin_key?: string | null
          name: string
          kind: string
          parent_id?: string | null
          sort_order?: number
          is_hidden?: boolean
          is_builtin?: boolean
          gl_code?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          tenant_id?: string
          builtin_key?: string | null
          name?: string
          kind?: string
          parent_id?: string | null
          sort_order?: number
          is_hidden?: boolean
          is_builtin?: boolean
          gl_code?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
      }
      project_category_budgets: {
        Row: {
          id: string
          tenant_id: string
          project_id: string
          category_id: string
          amount: number
          updated_by: string | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          tenant_id: string
          project_id: string
          category_id: string
          amount?: number
          updated_by?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          tenant_id?: string
          project_id?: string
          category_id?: string
          amount?: number
          updated_by?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
      }
      labor_field_definitions: {
        Row: {
          id: string
          tenant_id: string
          label: string
          field_type: string
          options: Json
          preset_key: string | null
          is_enabled: boolean
          sort_order: number
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          tenant_id: string
          label: string
          field_type: string
          options?: Json
          preset_key?: string | null
          is_enabled?: boolean
          sort_order?: number
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          tenant_id?: string
          label?: string
          field_type?: string
          options?: Json
          preset_key?: string | null
          is_enabled?: boolean
          sort_order?: number
          created_at?: string | null
          updated_at?: string | null
        }
      }
      project_assignments: {
        Row: {
          project_id: string
          user_id: string
          tenant_id: string
          created_at: string
        }
        Insert: {
          project_id: string
          user_id: string
          tenant_id: string
          created_at?: string
        }
        Update: {
          project_id?: string
          user_id?: string
          tenant_id?: string
          created_at?: string
        }
      }
      tenants: {
        Row: {
          id: string
          subdomain: string
          name: string
          email: string
          phone: string | null
          status: string | null
          plan: string | null
          settings: Json | null
          created_at: string | null
          updated_at: string | null
          subscription_ends_at: string | null
          billing_info: Json | null
        }
        Insert: {
          id?: string
          subdomain: string
          name: string
          email: string
          phone?: string | null
          status?: string | null
          plan?: string | null
          settings?: Json | null
          created_at?: string | null
          updated_at?: string | null
          subscription_ends_at?: string | null
          billing_info?: Json | null
        }
        Update: {
          id?: string
          subdomain?: string
          name?: string
          email?: string
          phone?: string | null
          status?: string | null
          plan?: string | null
          settings?: Json | null
          created_at?: string | null
          updated_at?: string | null
          subscription_ends_at?: string | null
          billing_info?: Json | null
        }
      }
      users: {
        Row: {
          id: string
          tenant_id: string | null
          name: string
          email: string
          role: string
          permissions: Json | null
          password_hash: string | null
          is_active: boolean | null
          last_login: string | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          tenant_id?: string | null
          name: string
          email: string
          role: string
          permissions?: Json | null
          password_hash?: string | null
          is_active?: boolean | null
          last_login?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          tenant_id?: string | null
          name?: string
          email?: string
          role?: string
          permissions?: Json | null
          password_hash?: string | null
          is_active?: boolean | null
          last_login?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
      }
      record_events: {
        Row: {
          id: string
          tenant_id: string
          entity_type: string
          entity_id: string
          event_type: string
          actor_id: string | null
          reason: string | null
          before_data: Json
          after_data: Json
          created_at: string
        }
        Insert: {
          id?: string
          tenant_id: string
          entity_type: string
          entity_id: string
          event_type: string
          actor_id?: string | null
          reason?: string | null
          before_data?: Json
          after_data?: Json
          created_at?: string
        }
        Update: {
          id?: string
          tenant_id?: string
          entity_type?: string
          entity_id?: string
          event_type?: string
          actor_id?: string | null
          reason?: string | null
          before_data?: Json
          after_data?: Json
          created_at?: string
        }
      }
      employee_project_rates: {
        Row: {
          id: string
          employee_id: string
          project_id: string
          tenant_id: string
          effective_date: string
          standard_rate: number
          ot_rate: number
          dt_rate: number
          mob_rate: number | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          employee_id: string
          project_id: string
          tenant_id: string
          effective_date: string
          standard_rate: number
          ot_rate: number
          dt_rate: number
          mob_rate?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          employee_id?: string
          project_id?: string
          tenant_id?: string
          effective_date?: string
          standard_rate?: number
          ot_rate?: number
          dt_rate?: number
          mob_rate?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
      }
      report_definitions: {
        Row: {
          id: string
          tenant_id: string
          owner_id: string
          name: string
          report_key: string
          config: Json
          is_shared: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          tenant_id: string
          owner_id: string
          name: string
          report_key: string
          config?: Json
          is_shared?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          tenant_id?: string
          owner_id?: string
          name?: string
          report_key?: string
          config?: Json
          is_shared?: boolean
          created_at?: string
          updated_at?: string
        }
      }
      report_schedules: {
        Row: {
          id: string
          tenant_id: string
          owner_id: string
          name: string
          report_key: string
          report_definition_id: string | null
          config: Json
          frequency: string
          weekday: number | null
          month_day: number | null
          send_hour: number
          formats: string[]
          status: string
          paused_reason: string | null
          next_run_at: string | null
          last_run_at: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          tenant_id: string
          owner_id: string
          name: string
          report_key: string
          report_definition_id?: string | null
          config?: Json
          frequency: string
          weekday?: number | null
          month_day?: number | null
          send_hour: number
          formats: string[]
          status?: string
          paused_reason?: string | null
          next_run_at?: string | null
          last_run_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          tenant_id?: string
          owner_id?: string
          name?: string
          report_key?: string
          report_definition_id?: string | null
          config?: Json
          frequency?: string
          weekday?: number | null
          month_day?: number | null
          send_hour?: number
          formats?: string[]
          status?: string
          paused_reason?: string | null
          next_run_at?: string | null
          last_run_at?: string | null
          created_at?: string
          updated_at?: string
        }
      }
      report_schedule_recipients: {
        Row: {
          id: string
          tenant_id: string
          schedule_id: string
          user_id: string
          unsubscribe_token: string
          unsubscribed_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          tenant_id: string
          schedule_id: string
          user_id: string
          unsubscribe_token?: string
          unsubscribed_at?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          tenant_id?: string
          schedule_id?: string
          user_id?: string
          unsubscribe_token?: string
          unsubscribed_at?: string | null
          created_at?: string
        }
      }
      report_runs: {
        Row: {
          id: string
          tenant_id: string
          schedule_id: string
          scheduled_for: string
          trigger: string
          status: string
          attempts: number
          lease_until: string | null
          started_at: string | null
          finished_at: string | null
          error: string | null
          created_by: string | null
          created_at: string
        }
        Insert: {
          id?: string
          tenant_id: string
          schedule_id: string
          scheduled_for: string
          trigger: string
          status?: string
          attempts?: number
          lease_until?: string | null
          started_at?: string | null
          finished_at?: string | null
          error?: string | null
          created_by?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          tenant_id?: string
          schedule_id?: string
          scheduled_for?: string
          trigger?: string
          status?: string
          attempts?: number
          lease_until?: string | null
          started_at?: string | null
          finished_at?: string | null
          error?: string | null
          created_by?: string | null
          created_at?: string
        }
      }
      report_deliveries: {
        Row: {
          id: string
          tenant_id: string
          run_id: string
          user_id: string
          email: string
          status: string
          resend_id: string | null
          error: string | null
          sent_at: string | null
        }
        Insert: {
          id?: string
          tenant_id: string
          run_id: string
          user_id: string
          email: string
          status?: string
          resend_id?: string | null
          error?: string | null
          sent_at?: string | null
        }
        Update: {
          id?: string
          tenant_id?: string
          run_id?: string
          user_id?: string
          email?: string
          status?: string
          resend_id?: string | null
          error?: string | null
          sent_at?: string | null
        }
      }
      billing_settings: {
        Row: {
          id: boolean
          enforcement_mode: string
          updated_at: string
        }
        Insert: {
          id?: boolean
          enforcement_mode?: string
          updated_at?: string
        }
        Update: {
          id?: boolean
          enforcement_mode?: string
          updated_at?: string
        }
      }
      tenant_billing: {
        Row: {
          tenant_id: string
          status: string
          plan_key: string | null
          extra_seats: number
          trial_started_at: string | null
          trial_ends_at: string | null
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          stripe_price_id: string | null
          current_period_end: string | null
          cancel_at_period_end: boolean
          past_due_since: string | null
          ended_at: string | null
          last_stripe_event_created: string | null
          pending_extra_seats: number | null
          pending_plan_key: string | null
          comped_reason: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          tenant_id: string
          status: string
          plan_key?: string | null
          extra_seats?: number
          trial_started_at?: string | null
          trial_ends_at?: string | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          stripe_price_id?: string | null
          current_period_end?: string | null
          cancel_at_period_end?: boolean
          past_due_since?: string | null
          ended_at?: string | null
          last_stripe_event_created?: string | null
          pending_extra_seats?: number | null
          pending_plan_key?: string | null
          comped_reason?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          tenant_id?: string
          status?: string
          plan_key?: string | null
          extra_seats?: number
          trial_started_at?: string | null
          trial_ends_at?: string | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          stripe_price_id?: string | null
          current_period_end?: string | null
          cancel_at_period_end?: boolean
          past_due_since?: string | null
          ended_at?: string | null
          last_stripe_event_created?: string | null
          pending_extra_seats?: number | null
          pending_plan_key?: string | null
          comped_reason?: string | null
          created_at?: string
          updated_at?: string
        }
      }
      billing_events: {
        Row: {
          id: string
          type: string
          stripe_created: string | null
          tenant_id: string | null
          status: string
          error: string | null
          payload: Json | null
          received_at: string
          processed_at: string | null
        }
        Insert: {
          id: string
          type: string
          stripe_created?: string | null
          tenant_id?: string | null
          status?: string
          error?: string | null
          payload?: Json | null
          received_at?: string
          processed_at?: string | null
        }
        Update: {
          id?: string
          type?: string
          stripe_created?: string | null
          tenant_id?: string | null
          status?: string
          error?: string | null
          payload?: Json | null
          received_at?: string
          processed_at?: string | null
        }
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      create_workspace: {
        Args: {
          p_name: string
          p_subdomain: string
          p_email: string
          p_phone?: string | null
          p_plan?: string | null
        }
        Returns: Json
      }
      accept_tenant_invitation: {
        Args: {
          p_token: string
        }
        Returns: Json
      }
      register_invitation_send: {
        Args: {
          p_invitation_id: string
        }
        Returns: undefined
      }
      set_labor_split: {
        Args: {
          p_enabled: boolean
        }
        Returns: undefined
      }
      apply_invite_project_assignments: {
        Args: {
          p_token: string
        }
        Returns: undefined
      }
      reverse_project_cost: {
        Args: {
          p_cost_id: string
          p_reason: string
          p_date: string
          p_fields?: Json | null
        }
        Returns: string
      }
      reverse_customer_invoice: {
        Args: {
          p_invoice_id: string
          p_reason: string
          p_date: string
          p_amount?: number | null
        }
        Returns: string
      }
      move_project_cost: {
        Args: {
          p_cost_id: string
          p_category_id: string
          p_reason: string
        }
        Returns: undefined
      }
      report_access_scope: {
        Args: { p_user_id: string }
        Returns: Json
      }
      report_next_run_at: {
        Args: {
          p_frequency: string
          p_weekday?: number | null
          p_month_day?: number | null
          p_send_hour: number
          p_tz: string
          p_after: string
        }
        Returns: string
      }
      claim_due_report_runs: {
        Args: { p_limit?: number }
        Returns: {
          id: string
          tenant_id: string
          schedule_id: string
          scheduled_for: string
          trigger: string
          status: string
          attempts: number
          lease_until: string | null
          started_at: string | null
          finished_at: string | null
          error: string | null
          created_by: string | null
          created_at: string
        }[]
      }
      employee_rates_as_of: {
        Args: {
          p_employee_id: string
          p_project_id: string
          p_on: string
        }
        Returns: {
          standard_rate: number
          ot_rate: number
          dt_rate: number
          mob_rate: number | null
          effective_date: string | null
          source: string
        }[]
      }
      billing_plan_included_seats: {
        Args: { p_plan: string }
        Returns: number
      }
      billing_trial_paid_seat_cap: {
        Args: Record<string, never>
        Returns: number
      }
      billing_paid_seats_used: {
        Args: { p_tenant: string }
        Returns: number
      }
      billing_paid_seats_reserved: {
        Args: { p_tenant: string }
        Returns: number
      }
      billing_seat_limit: {
        Args: { p_tenant: string }
        Returns: number
      }
      billing_access_state: {
        Args: { p_tenant: string }
        Returns: Json
      }
      billing_tenant_can_write: {
        Args: { p_tenant: string }
        Returns: boolean
      }
      billing_my_state: {
        Args: Record<string, never>
        Returns: Json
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