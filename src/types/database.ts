export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type UserRole = 'SUPER_ADMIN' | 'LANDLORD' | 'TENANT';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'DISABLED';
export type SubscriptionStatus = 'TRIAL' | 'ACTIVE' | 'EXPIRED' | 'DISABLED';
export type TenantStatus = 'PENDING_INVITE' | 'ACTIVE' | 'MOVED_OUT';
export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'REVOKED';
export type BillStatus = 'UNPAID' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'VOID';
export type PaymentMethod =
  | 'CASH'
  | 'BANK_TRANSFER'
  | 'GCASH'
  | 'MAYA'
  | 'CHECK'
  | 'OTHER';
export type NotificationType =
  | 'UPCOMING_5D'
  | 'DUE_TODAY'
  | 'OVERDUE_DAILY'
  | 'MANUAL_ALERT';
export type NotificationStatus = 'PENDING' | 'SENT' | 'CANCELLED' | 'FAILED';
export type PlatformTransactionType =
  | 'ACTIVATION'
  | 'RENEWAL'
  | 'REACTIVATION'
  | 'ADJUSTMENT';

export type Database = {
  public: {
    Tables: {
      users: {
        Row: {
          id: string;
          email: string;
          full_name: string;
          phone: string | null;
          role: UserRole;
          account_status: AccountStatus;
          email_verified_at: string | null;
          last_login_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          full_name?: string;
          phone?: string | null;
          role: UserRole;
          account_status?: AccountStatus;
          email_verified_at?: string | null;
          last_login_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          full_name?: string;
          phone?: string | null;
          role?: UserRole;
          account_status?: AccountStatus;
          email_verified_at?: string | null;
          last_login_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      landlord_profiles: {
        Row: {
          id: string;
          user_id: string;
          business_name: string;
          contact_email: string | null;
          contact_phone: string | null;
          address: string | null;
          timezone: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          business_name: string;
          contact_email?: string | null;
          contact_phone?: string | null;
          address?: string | null;
          timezone?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          business_name?: string;
          contact_email?: string | null;
          contact_phone?: string | null;
          address?: string | null;
          timezone?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      subscriptions: {
        Row: {
          id: string;
          landlord_id: string;
          plan_name: string;
          status: SubscriptionStatus;
          trial_starts_at: string;
          trial_ends_at: string;
          current_period_starts_at: string | null;
          current_period_ends_at: string | null;
          activated_by: string | null;
          activated_at: string | null;
          expired_at: string | null;
          disabled_at: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          landlord_id: string;
          plan_name?: string;
          status?: SubscriptionStatus;
          trial_starts_at: string;
          trial_ends_at: string;
          current_period_starts_at?: string | null;
          current_period_ends_at?: string | null;
          activated_by?: string | null;
          activated_at?: string | null;
          expired_at?: string | null;
          disabled_at?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          plan_name?: string;
          status?: SubscriptionStatus;
          trial_starts_at?: string;
          trial_ends_at?: string;
          current_period_starts_at?: string | null;
          current_period_ends_at?: string | null;
          activated_by?: string | null;
          activated_at?: string | null;
          expired_at?: string | null;
          disabled_at?: string | null;
          notes?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      properties: {
        Row: {
          id: string;
          landlord_id: string;
          name: string;
          address: string;
          description: string | null;
          contact_phone: string | null;
          contact_email: string | null;
          image_urls: string[];
          timezone: string;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          landlord_id: string;
          name: string;
          address: string;
          description?: string | null;
          contact_phone?: string | null;
          contact_email?: string | null;
          image_urls?: string[];
          timezone?: string;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          address?: string;
          description?: string | null;
          contact_phone?: string | null;
          contact_email?: string | null;
          image_urls?: string[];
          timezone?: string;
          is_active?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      rooms: {
        Row: {
          id: string;
          landlord_id: string;
          property_id: string;
          room_number: string;
          room_type: string;
          capacity: number;
          monthly_rate: number;
          description: string | null;
          is_under_maintenance: boolean;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          landlord_id: string;
          property_id: string;
          room_number: string;
          room_type: string;
          capacity: number;
          monthly_rate: number;
          description?: string | null;
          is_under_maintenance?: boolean;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          room_number?: string;
          room_type?: string;
          capacity?: number;
          monthly_rate?: number;
          description?: string | null;
          is_under_maintenance?: boolean;
          is_active?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      tenants: {
        Row: {
          id: string;
          landlord_id: string;
          user_id: string | null;
          property_id: string;
          room_id: string | null;
          full_name: string;
          email: string;
          phone: string | null;
          address: string | null;
          emergency_contact: string | null;
          status: TenantStatus;
          move_in_date: string;
          move_out_date: string | null;
          rent_due_day: number | null;
          monthly_rent: number;
          security_deposit: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          landlord_id: string;
          user_id?: string | null;
          property_id: string;
          room_id?: string | null;
          full_name: string;
          email: string;
          phone?: string | null;
          address?: string | null;
          emergency_contact?: string | null;
          status?: TenantStatus;
          move_in_date: string;
          move_out_date?: string | null;
          rent_due_day?: number | null;
          monthly_rent: number;
          security_deposit?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          property_id?: string;
          room_id?: string | null;
          full_name?: string;
          email?: string;
          phone?: string | null;
          address?: string | null;
          emergency_contact?: string | null;
          status?: TenantStatus;
          move_in_date?: string;
          move_out_date?: string | null;
          rent_due_day?: number | null;
          monthly_rent?: number;
          security_deposit?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      invitations: {
        Row: {
          id: string;
          landlord_id: string;
          tenant_id: string;
          email: string;
          token_hash: string;
          status: InvitationStatus;
          expires_at: string;
          accepted_at: string | null;
          created_by: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          landlord_id: string;
          tenant_id: string;
          email: string;
          token_hash: string;
          status?: InvitationStatus;
          expires_at: string;
          accepted_at?: string | null;
          created_by: string;
          created_at?: string;
        };
        Update: {
          status?: InvitationStatus;
          accepted_at?: string | null;
        };
        Relationships: [];
      };
      rental_bills: {
        Row: {
          id: string;
          landlord_id: string;
          tenant_id: string;
          property_id: string;
          room_id: string;
          billing_period_start: string;
          billing_period_end: string;
          due_date: string;
          base_rent: number | null;
          adjustments: number;
          amount_due: number;
          amount_paid: number;
          balance: number;
          status: BillStatus;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      payments: {
        Row: {
          id: string;
          landlord_id: string;
          tenant_id: string;
          amount: number;
          payment_date: string;
          method: PaymentMethod;
          reference_number: string | null;
          notes: string | null;
          is_reversal: boolean;
          reverses_payment_id: string | null;
          recorded_by: string;
          created_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      payment_allocations: {
        Row: {
          id: string;
          landlord_id: string;
          tenant_id: string;
          payment_id: string;
          bill_id: string;
          amount_allocated: number;
          created_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      expenses: {
        Row: {
          id: string;
          landlord_id: string;
          property_id: string | null;
          category: string;
          description: string;
          amount: number;
          expense_date: string;
          receipt_path: string | null;
          recorded_by: string;
          is_void: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      notifications: {
        Row: {
          id: string;
          landlord_id: string;
          tenant_id: string;
          bill_id: string | null;
          type: NotificationType;
          title: string;
          message: string;
          idempotency_key: string | null;
          scheduled_for: string | null;
          sent_at: string;
          read_at: string | null;
          status: NotificationStatus;
          created_by: string | null;
          created_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      announcements: {
        Row: {
          id: string;
          title: string;
          body: string;
          target_role: UserRole | null;
          is_published: boolean;
          published_at: string | null;
          expires_at: string | null;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          body: string;
          target_role?: UserRole | null;
          is_published?: boolean;
          published_at?: string | null;
          expires_at?: string | null;
          created_by: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string;
          body?: string;
          target_role?: UserRole | null;
          is_published?: boolean;
          published_at?: string | null;
          expires_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      platform_transactions: {
        Row: {
          id: string;
          landlord_id: string;
          subscription_id: string;
          amount: number;
          currency: string;
          transaction_type: PlatformTransactionType;
          reference_number: string | null;
          notes: string | null;
          recorded_by: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          landlord_id: string;
          subscription_id: string;
          amount: number;
          currency?: string;
          transaction_type: PlatformTransactionType;
          reference_number?: string | null;
          notes?: string | null;
          recorded_by: string;
          created_at?: string;
        };
        Update: Record<string, never>;
        Relationships: [];
      };
      audit_logs: {
        Row: {
          id: string;
          actor_user_id: string | null;
          actor_role: UserRole | null;
          landlord_id: string | null;
          action: string;
          entity_type: string;
          entity_id: string | null;
          metadata: Json;
          created_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      health_check: {
        Args: Record<string, never>;
        Returns: Json;
      };
      current_user_role: {
        Args: Record<string, never>;
        Returns: UserRole | null;
      };
      is_super_admin: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      current_landlord_id: {
        Args: Record<string, never>;
        Returns: string | null;
      };
      current_landlord_has_active_subscription: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      current_user_tenant_ids: {
        Args: Record<string, never>;
        Returns: string[];
      };
      current_active_tenant_id: {
        Args: Record<string, never>;
        Returns: string | null;
      };
      current_active_tenant_property_id: {
        Args: Record<string, never>;
        Returns: string | null;
      };
      current_active_tenant_room_id: {
        Args: Record<string, never>;
        Returns: string | null;
      };
      current_tenant_landlord_has_active_subscription: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      get_my_auth_context: {
        Args: Record<string, never>;
        Returns: Json;
      };
      register_landlord_profile: {
        Args: {
          p_full_name: string;
          p_business_name: string;
          p_phone?: string | null;
          p_timezone?: string;
        };
        Returns: Json;
      };
      touch_last_login: {
        Args: Record<string, never>;
        Returns: undefined;
      };
      admin_get_platform_summary: {
        Args: Record<string, never>;
        Returns: Json;
      };
      admin_list_landlords: {
        Args: Record<string, never>;
        Returns: Json;
      };
      admin_activate_subscription: {
        Args: {
          p_landlord_id: string;
          p_months: number;
          p_plan_name?: string;
          p_amount?: number;
          p_reference_number?: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      admin_disable_subscription: {
        Args: {
          p_landlord_id: string;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      admin_set_user_account_status: {
        Args: {
          p_user_id: string;
          p_account_status: AccountStatus;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      landlord_get_dashboard_summary: {
        Args: Record<string, never>;
        Returns: Json;
      };
      landlord_update_profile: {
        Args: {
          p_business_name: string;
          p_contact_email?: string | null;
          p_contact_phone?: string | null;
          p_address?: string | null;
          p_timezone?: string;
        };
        Returns: Json;
      };
      landlord_list_properties: {
        Args: Record<string, never>;
        Returns: Json;
      };
      landlord_save_property: {
        Args: {
          p_id?: string | null;
          p_name: string;
          p_address: string;
          p_description?: string | null;
          p_contact_phone?: string | null;
          p_contact_email?: string | null;
          p_timezone?: string;
          p_is_active?: boolean;
        };
        Returns: Json;
      };
      landlord_list_rooms: {
        Args: {
          p_property_id?: string | null;
        };
        Returns: Json;
      };
      landlord_save_room: {
        Args: {
          p_id?: string | null;
          p_property_id: string;
          p_room_number: string;
          p_room_type: string;
          p_capacity: number;
          p_monthly_rate: number;
          p_description?: string | null;
          p_is_under_maintenance?: boolean;
          p_is_active?: boolean;
        };
        Returns: Json;
      };
      landlord_list_tenants: {
        Args: {
          p_property_id?: string | null;
        };
        Returns: Json;
      };
      landlord_create_tenant_with_invite: {
        Args: {
          p_property_id: string;
          p_room_id: string;
          p_full_name: string;
          p_email: string;
          p_move_in_date: string;
          p_monthly_rent: number;
          p_security_deposit?: number;
          p_rent_due_day?: number | null;
          p_phone?: string | null;
          p_address?: string | null;
          p_emergency_contact?: string | null;
        };
        Returns: Json;
      };
      landlord_update_tenant: {
        Args: {
          p_tenant_id: string;
          p_property_id: string;
          p_room_id: string;
          p_full_name: string;
          p_move_in_date: string;
          p_monthly_rent: number;
          p_security_deposit?: number;
          p_rent_due_day?: number | null;
          p_phone?: string | null;
          p_address?: string | null;
          p_emergency_contact?: string | null;
        };
        Returns: Json;
      };
      landlord_move_out_tenant: {
        Args: {
          p_tenant_id: string;
          p_move_out_date?: string | null;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      landlord_reissue_invitation: {
        Args: {
          p_tenant_id: string;
        };
        Returns: Json;
      };
      landlord_revoke_invitation: {
        Args: {
          p_invitation_id: string;
        };
        Returns: Json;
      };
      preview_tenant_invitation: {
        Args: {
          p_token: string;
        };
        Returns: Json;
      };
      accept_tenant_invitation: {
        Args: {
          p_token: string;
        };
        Returns: Json;
      };
      landlord_list_bills: {
        Args: {
          p_property_id?: string | null;
          p_tenant_id?: string | null;
        };
        Returns: Json;
      };
      landlord_create_bill: {
        Args: {
          p_tenant_id: string;
          p_billing_period_start: string;
          p_billing_period_end: string;
          p_due_date: string;
          p_base_rent: number;
          p_adjustments?: number;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      landlord_generate_monthly_bills: {
        Args: {
          p_billing_month: string;
          p_property_id?: string | null;
        };
        Returns: Json;
      };
      landlord_void_bill: {
        Args: {
          p_bill_id: string;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      landlord_list_payments: {
        Args: {
          p_tenant_id?: string | null;
        };
        Returns: Json;
      };
      landlord_record_payment: {
        Args: {
          p_tenant_id: string;
          p_amount: number;
          p_payment_date: string;
          p_method: PaymentMethod;
          p_reference_number?: string | null;
          p_notes?: string | null;
          p_allocations?: Json | null;
        };
        Returns: Json;
      };
      landlord_reverse_payment: {
        Args: {
          p_payment_id: string;
          p_reason: string;
        };
        Returns: Json;
      };
      tenant_get_portal_overview: {
        Args: Record<string, never>;
        Returns: Json;
      };
      tenant_list_bills: {
        Args: Record<string, never>;
        Returns: Json;
      };
      tenant_list_payments: {
        Args: Record<string, never>;
        Returns: Json;
      };
      tenant_update_profile: {
        Args: {
          p_phone?: string | null;
          p_address?: string | null;
          p_emergency_contact?: string | null;
        };
        Returns: Json;
      };
      landlord_run_due_reminders: {
        Args: Record<string, never>;
        Returns: Json;
      };
      landlord_list_notifications: {
        Args: {
          p_tenant_id?: string | null;
          p_type?: NotificationType | null;
        };
        Returns: Json;
      };
      landlord_send_manual_alert: {
        Args: {
          p_tenant_id: string;
          p_title: string;
          p_message: string;
          p_bill_id?: string | null;
        };
        Returns: Json;
      };
      tenant_list_notifications: {
        Args: Record<string, never>;
        Returns: Json;
      };
      tenant_mark_notifications_read: {
        Args: {
          p_notification_id?: string | null;
        };
        Returns: Json;
      };
      landlord_list_expenses: {
        Args: {
          p_property_id?: string | null;
          p_start_date?: string | null;
          p_end_date?: string | null;
          p_include_void?: boolean;
        };
        Returns: Json;
      };
      landlord_save_expense: {
        Args: {
          p_id?: string | null;
          p_property_id?: string | null;
          p_category: string;
          p_description: string;
          p_amount: number;
          p_expense_date: string;
          p_receipt_path?: string | null;
        };
        Returns: Json;
      };
      landlord_void_expense: {
        Args: {
          p_expense_id: string;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      landlord_get_operational_report: {
        Args: {
          p_start_date: string;
          p_end_date: string;
          p_property_id?: string | null;
        };
        Returns: Json;
      };
    };
    Enums: {
      user_role: UserRole;
      account_status: AccountStatus;
      subscription_status: SubscriptionStatus;
      tenant_status: TenantStatus;
      invitation_status: InvitationStatus;
      bill_status: BillStatus;
      payment_method: PaymentMethod;
      notification_type: NotificationType;
      notification_status: NotificationStatus;
      platform_transaction_type: PlatformTransactionType;
    };
    CompositeTypes: Record<string, never>;
  };
}
