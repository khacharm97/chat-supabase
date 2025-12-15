# Chat Test System

A full-stack chat application built with React, TypeScript, and Supabase (PostgreSQL + Auth + Storage + Realtime).

## Setup Instructions

### 1. Supabase Setup

1. Create a new Supabase project at [supabase.com](https://supabase.com)

2. **Create Storage bucket first** (before running schema):
   - Create a new bucket:
     - Name: `chat-photos`
     - Public: `false` (private bucket)
     - Enable RLS policies

3. **Run the complete schema**:
   - Go to SQL Editor in Supabase Dashboard
   - Copy and paste the entire contents of `supabase/schema.sql`
   - Click "Run" to execute

### 2. Environment Variables

Create a `.env.local` file in the root directory:

```env
VITE_SUPABASE_URL=your_supabase_project_url
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
```

### 3. Install Dependencies

```bash
npm install
```

### 4. Run Development Server

```bash
npm run dev
```

The app will be available at `http://localhost:5173` (or the port Vite assigns).

## Development

### Build for Production

```bash
npm run build
```

### Preview Production Build

```bash
npm run preview
```
