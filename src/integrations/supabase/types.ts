export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5";
  };
  public: {
    Tables: {
      brain_facts: {
        Row: {
          amount: number;
          booked_entry_id: string | null;
          brain_id: string;
          created_at: string;
          dedup_key: string;
          direction: Database["public"]["Enums"]["entry_direction"];
          entry_date: string;
          id: string;
          kind: Database["public"]["Enums"]["brain_fact_kind"];
          matched_entry_id: string | null;
          merchant: string | null;
          note: string | null;
          person_id: string | null;
          raw: Json;
          source_id: string | null;
          status: Database["public"]["Enums"]["brain_fact_status"];
          target_pot_id: string;
          updated_at: string;
        };
        Insert: {
          amount: number;
          booked_entry_id?: string | null;
          brain_id: string;
          created_at?: string;
          dedup_key: string;
          direction: Database["public"]["Enums"]["entry_direction"];
          entry_date: string;
          id?: string;
          kind?: Database["public"]["Enums"]["brain_fact_kind"];
          matched_entry_id?: string | null;
          merchant?: string | null;
          note?: string | null;
          person_id?: string | null;
          raw?: Json;
          source_id?: string | null;
          status?: Database["public"]["Enums"]["brain_fact_status"];
          target_pot_id: string;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          booked_entry_id?: string | null;
          brain_id?: string;
          created_at?: string;
          dedup_key?: string;
          direction?: Database["public"]["Enums"]["entry_direction"];
          entry_date?: string;
          id?: string;
          kind?: Database["public"]["Enums"]["brain_fact_kind"];
          matched_entry_id?: string | null;
          merchant?: string | null;
          note?: string | null;
          person_id?: string | null;
          raw?: Json;
          source_id?: string | null;
          status?: Database["public"]["Enums"]["brain_fact_status"];
          target_pot_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "brain_facts_booked_entry_id_fkey";
            columns: ["booked_entry_id"];
            isOneToOne: true;
            referencedRelation: "entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "brain_facts_brain_id_fkey";
            columns: ["brain_id"];
            isOneToOne: false;
            referencedRelation: "jar_brains";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "brain_facts_matched_entry_id_fkey";
            columns: ["matched_entry_id"];
            isOneToOne: false;
            referencedRelation: "entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "brain_facts_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "brain_facts_source_id_fkey";
            columns: ["source_id"];
            isOneToOne: false;
            referencedRelation: "brain_sources";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "brain_facts_target_pot_id_fkey";
            columns: ["target_pot_id"];
            isOneToOne: false;
            referencedRelation: "pots";
            referencedColumns: ["id"];
          },
        ];
      };
      brain_ingest_jobs: {
        Row: {
          attempts: number;
          created_at: string;
          id: string;
          last_error: string | null;
          source_id: string;
          status: Database["public"]["Enums"]["brain_job_status"];
          step: Database["public"]["Enums"]["brain_job_step"];
          updated_at: string;
        };
        Insert: {
          attempts?: number;
          created_at?: string;
          id?: string;
          last_error?: string | null;
          source_id: string;
          status?: Database["public"]["Enums"]["brain_job_status"];
          step: Database["public"]["Enums"]["brain_job_step"];
          updated_at?: string;
        };
        Update: {
          attempts?: number;
          created_at?: string;
          id?: string;
          last_error?: string | null;
          source_id?: string;
          status?: Database["public"]["Enums"]["brain_job_status"];
          step?: Database["public"]["Enums"]["brain_job_step"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "brain_ingest_jobs_source_id_fkey";
            columns: ["source_id"];
            isOneToOne: false;
            referencedRelation: "brain_sources";
            referencedColumns: ["id"];
          },
        ];
      };
      brain_messages: {
        Row: {
          client_message_id: string | null;
          created_at: string;
          id: string;
          parts: Json;
          role: string;
          thread_id: string;
          user_id: string | null;
        };
        Insert: {
          client_message_id?: string | null;
          created_at?: string;
          id?: string;
          parts: Json;
          role: string;
          thread_id: string;
          user_id?: string | null;
        };
        Update: {
          client_message_id?: string | null;
          created_at?: string;
          id?: string;
          parts?: Json;
          role?: string;
          thread_id?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "brain_messages_thread_id_fkey";
            columns: ["thread_id"];
            isOneToOne: false;
            referencedRelation: "brain_threads";
            referencedColumns: ["id"];
          },
        ];
      };
      brain_message_feedback: {
        Row: {
          created_at: string;
          id: string;
          message_id: string;
          user_id: string;
          vote: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          message_id: string;
          user_id: string;
          vote: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          message_id?: string;
          user_id?: string;
          vote?: string;
        };
        Relationships: [
          {
            foreignKeyName: "brain_message_feedback_message_id_fkey";
            columns: ["message_id"];
            isOneToOne: false;
            referencedRelation: "brain_messages";
            referencedColumns: ["id"];
          },
        ];
      };
      brain_rate_windows: {
        Row: {
          brain_id: string;
          count: number;
          id: string;
          kind: string;
          user_id: string | null;
          window_start: string;
        };
        Insert: {
          brain_id: string;
          count?: number;
          id?: string;
          kind: string;
          user_id?: string | null;
          window_start: string;
        };
        Update: {
          brain_id?: string;
          count?: number;
          id?: string;
          kind?: string;
          user_id?: string | null;
          window_start?: string;
        };
        Relationships: [
          {
            foreignKeyName: "brain_rate_windows_brain_id_fkey";
            columns: ["brain_id"];
            isOneToOne: false;
            referencedRelation: "jar_brains";
            referencedColumns: ["id"];
          },
        ];
      };
      brain_sources: {
        Row: {
          brain_id: string;
          byte_size: number;
          created_at: string;
          error: string | null;
          fact_count: number;
          filename: string;
          id: string;
          index_status: Database["public"]["Enums"]["brain_index_status"];
          mime: string;
          sha256: string;
          status: Database["public"]["Enums"]["brain_source_status"];
          storage_path: string;
          truncated: boolean;
          uploaded_by: string;
          xai_file_id: string | null;
        };
        Insert: {
          brain_id: string;
          byte_size: number;
          created_at?: string;
          error?: string | null;
          fact_count?: number;
          filename: string;
          id?: string;
          index_status?: Database["public"]["Enums"]["brain_index_status"];
          mime: string;
          sha256: string;
          status?: Database["public"]["Enums"]["brain_source_status"];
          storage_path: string;
          truncated?: boolean;
          uploaded_by: string;
          xai_file_id?: string | null;
        };
        Update: {
          brain_id?: string;
          byte_size?: number;
          created_at?: string;
          error?: string | null;
          fact_count?: number;
          filename?: string;
          id?: string;
          index_status?: Database["public"]["Enums"]["brain_index_status"];
          mime?: string;
          sha256?: string;
          status?: Database["public"]["Enums"]["brain_source_status"];
          storage_path?: string;
          truncated?: boolean;
          uploaded_by?: string;
          xai_file_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "brain_sources_brain_id_fkey";
            columns: ["brain_id"];
            isOneToOne: false;
            referencedRelation: "jar_brains";
            referencedColumns: ["id"];
          },
        ];
      };
      brain_proposal_resolutions: {
        Row: {
          brain_id: string;
          created_at: string;
          kind: string;
          outcome: string;
          payload: Json;
          proposal_id: string;
          summary: string;
          user_id: string | null;
        };
        Insert: {
          brain_id: string;
          created_at?: string;
          kind: string;
          outcome: string;
          payload?: Json;
          proposal_id: string;
          summary: string;
          user_id?: string | null;
        };
        Update: {
          brain_id?: string;
          created_at?: string;
          kind?: string;
          outcome?: string;
          payload?: Json;
          proposal_id?: string;
          summary?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "brain_proposal_resolutions_brain_id_fkey";
            columns: ["brain_id"];
            isOneToOne: false;
            referencedRelation: "jar_brains";
            referencedColumns: ["id"];
          },
        ];
      };
      brain_threads: {
        Row: {
          brain_id: string;
          created_at: string;
          created_by: string;
          id: string;
          title: string | null;
          title_stub: boolean;
          updated_at: string;
        };
        Insert: {
          brain_id: string;
          created_at?: string;
          created_by: string;
          id?: string;
          title?: string | null;
          title_stub?: boolean;
          updated_at?: string;
        };
        Update: {
          brain_id?: string;
          created_at?: string;
          created_by?: string;
          id?: string;
          title?: string | null;
          title_stub?: boolean;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "brain_threads_brain_id_fkey";
            columns: ["brain_id"];
            isOneToOne: false;
            referencedRelation: "jar_brains";
            referencedColumns: ["id"];
          },
        ];
      };
      brain_usage_events: {
        Row: {
          brain_id: string;
          cached_tokens: number | null;
          completion_tokens: number | null;
          created_at: string;
          id: string;
          kind: string;
          model: string | null;
          prompt_tokens: number | null;
          reasoning_tokens: number | null;
          tool_steps: number | null;
          user_id: string;
        };
        Insert: {
          brain_id: string;
          cached_tokens?: number | null;
          completion_tokens?: number | null;
          created_at?: string;
          id?: string;
          kind: string;
          model?: string | null;
          prompt_tokens?: number | null;
          reasoning_tokens?: number | null;
          tool_steps?: number | null;
          user_id: string;
        };
        Update: {
          brain_id?: string;
          cached_tokens?: number | null;
          completion_tokens?: number | null;
          created_at?: string;
          id?: string;
          kind?: string;
          model?: string | null;
          prompt_tokens?: number | null;
          reasoning_tokens?: number | null;
          tool_steps?: number | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "brain_usage_events_brain_id_fkey";
            columns: ["brain_id"];
            isOneToOne: false;
            referencedRelation: "jar_brains";
            referencedColumns: ["id"];
          },
        ];
      };
      entries: {
        Row: {
          amount: number;
          created_at: string;
          direction: Database["public"]["Enums"]["entry_direction"];
          entry_date: string;
          id: string;
          note: string | null;
          person_id: string | null;
          pot_id: string;
          recurring_entry_id: string | null;
          transfer_group: string | null;
          transfer_pot_id: string | null;
        };
        Insert: {
          amount: number;
          created_at?: string;
          direction: Database["public"]["Enums"]["entry_direction"];
          entry_date?: string;
          id?: string;
          note?: string | null;
          person_id?: string | null;
          pot_id: string;
          recurring_entry_id?: string | null;
          transfer_group?: string | null;
          transfer_pot_id?: string | null;
        };
        Update: {
          amount?: number;
          created_at?: string;
          direction?: Database["public"]["Enums"]["entry_direction"];
          entry_date?: string;
          id?: string;
          note?: string | null;
          person_id?: string | null;
          pot_id?: string;
          recurring_entry_id?: string | null;
          transfer_group?: string | null;
          transfer_pot_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "entries_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "entries_pot_id_fkey";
            columns: ["pot_id"];
            isOneToOne: false;
            referencedRelation: "pots";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "entries_recurring_entry_id_fkey";
            columns: ["recurring_entry_id"];
            isOneToOne: false;
            referencedRelation: "recurring_entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "entries_transfer_pot_id_fkey";
            columns: ["transfer_pot_id"];
            isOneToOne: false;
            referencedRelation: "pots";
            referencedColumns: ["id"];
          },
        ];
      };
      jar_brains: {
        Row: {
          created_at: string;
          disabled_at: string | null;
          id: string;
          pot_id: string;
          xai_collection_id: string | null;
        };
        Insert: {
          created_at?: string;
          disabled_at?: string | null;
          id?: string;
          pot_id: string;
          xai_collection_id?: string | null;
        };
        Update: {
          created_at?: string;
          disabled_at?: string | null;
          id?: string;
          pot_id?: string;
          xai_collection_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "jar_brains_pot_id_fkey";
            columns: ["pot_id"];
            isOneToOne: true;
            referencedRelation: "pots";
            referencedColumns: ["id"];
          },
        ];
      };
      people: {
        Row: {
          archived: boolean;
          created_at: string;
          id: string;
          name: string;
          note: string | null;
          pot_id: string;
        };
        Insert: {
          archived?: boolean;
          created_at?: string;
          id?: string;
          name: string;
          note?: string | null;
          pot_id: string;
        };
        Update: {
          archived?: boolean;
          created_at?: string;
          id?: string;
          name?: string;
          note?: string | null;
          pot_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "people_pot_id_fkey";
            columns: ["pot_id"];
            isOneToOne: false;
            referencedRelation: "pots";
            referencedColumns: ["id"];
          },
        ];
      };
      pots: {
        Row: {
          created_at: string;
          currency: string;
          currency_symbol: string;
          id: string;
          name: string;
          owner_user_id: string | null;
          parent_pot_id: string | null;
        };
        Insert: {
          created_at?: string;
          currency: string;
          currency_symbol: string;
          id?: string;
          name: string;
          owner_user_id?: string | null;
          parent_pot_id?: string | null;
        };
        Update: {
          created_at?: string;
          currency?: string;
          currency_symbol?: string;
          id?: string;
          name?: string;
          owner_user_id?: string | null;
          parent_pot_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "pots_parent_pot_id_fkey";
            columns: ["parent_pot_id"];
            isOneToOne: false;
            referencedRelation: "pots";
            referencedColumns: ["id"];
          },
        ];
      };
      recurring_entries: {
        Row: {
          amount: number;
          created_at: string;
          direction: Database["public"]["Enums"]["entry_direction"];
          end_date: string | null;
          frequency: string;
          id: string;
          next_date: string;
          note: string | null;
          paused: boolean;
          person_id: string | null;
          pot_id: string;
        };
        Insert: {
          amount: number;
          created_at?: string;
          direction: Database["public"]["Enums"]["entry_direction"];
          end_date?: string | null;
          frequency: string;
          id?: string;
          next_date: string;
          note?: string | null;
          paused?: boolean;
          person_id?: string | null;
          pot_id: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          direction?: Database["public"]["Enums"]["entry_direction"];
          end_date?: string | null;
          frequency?: string;
          id?: string;
          next_date?: string;
          note?: string | null;
          paused?: boolean;
          person_id?: string | null;
          pot_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "recurring_entries_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recurring_entries_pot_id_fkey";
            columns: ["pot_id"];
            isOneToOne: false;
            referencedRelation: "pots";
            referencedColumns: ["id"];
          },
        ];
      };
      saved_jars: {
        Row: {
          created_at: string;
          pot_id: string;
          role: Database["public"]["Enums"]["share_role"];
          token: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          pot_id: string;
          role: Database["public"]["Enums"]["share_role"];
          token: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          pot_id?: string;
          role?: Database["public"]["Enums"]["share_role"];
          token?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "saved_jars_pot_id_fkey";
            columns: ["pot_id"];
            isOneToOne: false;
            referencedRelation: "pots";
            referencedColumns: ["id"];
          },
        ];
      };
      share_links: {
        Row: {
          allowed_person_ids: string[] | null;
          created_at: string;
          id: string;
          label: string | null;
          pot_id: string;
          revoked: boolean;
          role: Database["public"]["Enums"]["share_role"];
          token_hash: string;
        };
        Insert: {
          allowed_person_ids?: string[] | null;
          created_at?: string;
          id?: string;
          label?: string | null;
          pot_id: string;
          revoked?: boolean;
          role: Database["public"]["Enums"]["share_role"];
          token_hash: string;
        };
        Update: {
          allowed_person_ids?: string[] | null;
          created_at?: string;
          id?: string;
          label?: string | null;
          pot_id?: string;
          revoked?: boolean;
          role?: Database["public"]["Enums"]["share_role"];
          token_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: "share_links_pot_id_fkey";
            columns: ["pot_id"];
            isOneToOne: false;
            referencedRelation: "pots";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      [_ in never]: never;
    };
    Enums: {
      brain_fact_kind: "upload" | "chat";
      brain_fact_status: "pending" | "booking" | "booked" | "dismissed";
      brain_index_status: "pending" | "ready" | "failed";
      brain_job_status: "queued" | "running" | "done" | "failed";
      brain_job_step: "extract" | "index";
      brain_source_status: "queued" | "extracting" | "ready" | "failed";
      entry_direction: "in" | "out";
      share_role: "viewer" | "editor" | "scoped_editor" | "owner";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      brain_fact_kind: ["upload", "chat"],
      brain_fact_status: ["pending", "booking", "booked", "dismissed"],
      brain_index_status: ["pending", "ready", "failed"],
      brain_job_status: ["queued", "running", "done", "failed"],
      brain_job_step: ["extract", "index"],
      brain_source_status: ["queued", "extracting", "ready", "failed"],
      entry_direction: ["in", "out"],
      share_role: ["viewer", "editor", "scoped_editor", "owner"],
    },
  },
} as const;
