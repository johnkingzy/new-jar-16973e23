export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      entries: {
        Row: {
          amount: number
          created_at: string
          direction: Database["public"]["Enums"]["entry_direction"]
          entry_date: string
          id: string
          note: string | null
          person_id: string | null
          pot_id: string
          recurring_entry_id: string | null
          transfer_group: string | null
          transfer_pot_id: string | null
        }
        Insert: {
          amount: number
          created_at?: string
          direction: Database["public"]["Enums"]["entry_direction"]
          entry_date?: string
          id?: string
          note?: string | null
          person_id?: string | null
          pot_id: string
          recurring_entry_id?: string | null
          transfer_group?: string | null
          transfer_pot_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          direction?: Database["public"]["Enums"]["entry_direction"]
          entry_date?: string
          id?: string
          note?: string | null
          person_id?: string | null
          pot_id?: string
          recurring_entry_id?: string | null
          transfer_group?: string | null
          transfer_pot_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "entries_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_pot_id_fkey"
            columns: ["pot_id"]
            isOneToOne: false
            referencedRelation: "pots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_recurring_entry_id_fkey"
            columns: ["recurring_entry_id"]
            isOneToOne: false
            referencedRelation: "recurring_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_transfer_pot_id_fkey"
            columns: ["transfer_pot_id"]
            isOneToOne: false
            referencedRelation: "pots"
            referencedColumns: ["id"]
          },
        ]
      }
      people: {
        Row: {
          archived: boolean
          created_at: string
          id: string
          name: string
          note: string | null
          pot_id: string
        }
        Insert: {
          archived?: boolean
          created_at?: string
          id?: string
          name: string
          note?: string | null
          pot_id: string
        }
        Update: {
          archived?: boolean
          created_at?: string
          id?: string
          name?: string
          note?: string | null
          pot_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "people_pot_id_fkey"
            columns: ["pot_id"]
            isOneToOne: false
            referencedRelation: "pots"
            referencedColumns: ["id"]
          },
        ]
      }
      pots: {
        Row: {
          created_at: string
          currency: string
          currency_symbol: string
          id: string
          name: string
          owner_user_id: string | null
          parent_pot_id: string | null
        }
        Insert: {
          created_at?: string
          currency: string
          currency_symbol: string
          id?: string
          name: string
          owner_user_id?: string | null
          parent_pot_id?: string | null
        }
        Update: {
          created_at?: string
          currency?: string
          currency_symbol?: string
          id?: string
          name?: string
          owner_user_id?: string | null
          parent_pot_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pots_parent_pot_id_fkey"
            columns: ["parent_pot_id"]
            isOneToOne: false
            referencedRelation: "pots"
            referencedColumns: ["id"]
          },
        ]
      }
      recurring_entries: {
        Row: {
          amount: number
          created_at: string
          direction: Database["public"]["Enums"]["entry_direction"]
          end_date: string | null
          frequency: string
          id: string
          next_date: string
          note: string | null
          paused: boolean
          person_id: string | null
          pot_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          direction: Database["public"]["Enums"]["entry_direction"]
          end_date?: string | null
          frequency: string
          id?: string
          next_date: string
          note?: string | null
          paused?: boolean
          person_id?: string | null
          pot_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          direction?: Database["public"]["Enums"]["entry_direction"]
          end_date?: string | null
          frequency?: string
          id?: string
          next_date?: string
          note?: string | null
          paused?: boolean
          person_id?: string | null
          pot_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recurring_entries_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recurring_entries_pot_id_fkey"
            columns: ["pot_id"]
            isOneToOne: false
            referencedRelation: "pots"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_jars: {
        Row: {
          created_at: string
          pot_id: string
          role: Database["public"]["Enums"]["share_role"]
          token: string
          user_id: string
        }
        Insert: {
          created_at?: string
          pot_id: string
          role: Database["public"]["Enums"]["share_role"]
          token: string
          user_id: string
        }
        Update: {
          created_at?: string
          pot_id?: string
          role?: Database["public"]["Enums"]["share_role"]
          token?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_jars_pot_id_fkey"
            columns: ["pot_id"]
            isOneToOne: false
            referencedRelation: "pots"
            referencedColumns: ["id"]
          },
        ]
      }
      share_links: {
        Row: {
          allowed_person_ids: string[] | null
          created_at: string
          id: string
          label: string | null
          pot_id: string
          revoked: boolean
          role: Database["public"]["Enums"]["share_role"]
          token_hash: string
        }
        Insert: {
          allowed_person_ids?: string[] | null
          created_at?: string
          id?: string
          label?: string | null
          pot_id: string
          revoked?: boolean
          role: Database["public"]["Enums"]["share_role"]
          token_hash: string
        }
        Update: {
          allowed_person_ids?: string[] | null
          created_at?: string
          id?: string
          label?: string | null
          pot_id?: string
          revoked?: boolean
          role?: Database["public"]["Enums"]["share_role"]
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "share_links_pot_id_fkey"
            columns: ["pot_id"]
            isOneToOne: false
            referencedRelation: "pots"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      entry_direction: "in" | "out"
      share_role: "viewer" | "editor" | "scoped_editor" | "owner"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      entry_direction: ["in", "out"],
      share_role: ["viewer", "editor", "scoped_editor", "owner"],
    },
  },
} as const
