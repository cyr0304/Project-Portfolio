package com.suika.fruitslice;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import org.json.JSONArray;
import org.json.JSONObject;
import java.time.Instant;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

final class RecordsStore extends SQLiteOpenHelper {
    private static final String[] NUMBERS={"score","durationSeconds","sliced","missed","bombs","perfects","bestCombo","maxStreak","level","lives"};
    private static final Set<String> STATUSES=new HashSet<>(Arrays.asList("playing","completed","abandoned","closed","interrupted"));
    RecordsStore(Context context) { super(context,"suika-records.db",null,1);setWriteAheadLoggingEnabled(true); }
    @Override public void onConfigure(SQLiteDatabase db) { db.execSQL("PRAGMA synchronous=FULL"); }
    @Override public void onCreate(SQLiteDatabase db) { db.execSQL("CREATE TABLE runs (id TEXT PRIMARY KEY, started_at TEXT NOT NULL, status TEXT NOT NULL, payload TEXT NOT NULL)"); }
    @Override public void onUpgrade(SQLiteDatabase db,int oldVersion,int newVersion) { }

    synchronized void recover() throws Exception {
        SQLiteDatabase db=getWritableDatabase();db.beginTransaction();
        try(Cursor c=db.rawQuery("SELECT payload FROM runs WHERE status='playing'",null)) {
            while(c.moveToNext()){JSONObject r=new JSONObject(c.getString(0));r.put("status","interrupted");r.put("reason","recovered_after_exit");r.put("updatedAt",Instant.now().toString());put(db,r);}db.setTransactionSuccessful();
        } finally {db.endTransaction();}
    }
    private JSONObject sanitize(JSONObject source) throws Exception {
        String id=source.optString("id"),status=source.optString("status");
        if(!id.matches("[a-zA-Z0-9_-]{8,100}")||!STATUSES.contains(status))throw new IllegalArgumentException("记录格式无效");
        JSONObject r=new JSONObject();r.put("id",id);r.put("status",status);
        Instant.parse(source.getString("startedAt"));Instant.parse(source.getString("updatedAt"));r.put("startedAt",source.getString("startedAt"));r.put("updatedAt",source.getString("updatedAt"));
        String reason=source.optString("reason","");r.put("reason",reason.substring(0,Math.min(80,reason.length())));
        for(String key:NUMBERS){double n=source.optDouble(key,0);if(!Double.isFinite(n)||n<0||n>1e9)throw new IllegalArgumentException("记录数值无效");if(key.equals("durationSeconds"))r.put(key,Math.round(n*1000)/1000.0);else r.put(key,(long)Math.floor(n));}
        r.put("level",Math.max(1,Math.min(9,r.getInt("level"))));r.put("lives",Math.min(3,r.getInt("lives")));return r;
    }
    private void put(SQLiteDatabase db,JSONObject r) throws Exception {
        ContentValues values=new ContentValues();values.put("id",r.getString("id"));values.put("started_at",r.getString("startedAt"));values.put("status",r.getString("status"));values.put("payload",r.toString());
        if(db.insertWithOnConflict("runs",null,values,SQLiteDatabase.CONFLICT_REPLACE)<0)throw new IllegalStateException("记录写入失败");
    }
    synchronized JSONObject write(String json) throws Exception {
        JSONObject r=sanitize(new JSONObject(json));SQLiteDatabase db=getWritableDatabase();db.beginTransaction();
        try {
            try(Cursor c=db.rawQuery("SELECT payload FROM runs WHERE id=?",new String[]{r.getString("id")})) {
                if(c.moveToFirst()) {
                    JSONObject old=new JSONObject(c.getString(0));if(!old.getString("status").equals("playing")){db.setTransactionSuccessful();return old;}
                    r.put("startedAt",old.getString("startedAt"));for(String key:NUMBERS){double n=key.equals("lives")?Math.min(old.optDouble(key),r.optDouble(key)):Math.max(old.optDouble(key),r.optDouble(key));if(key.equals("durationSeconds"))r.put(key,n);else r.put(key,(long)n);}
                }
            }
            put(db,r);db.setTransactionSuccessful();return r;
        } finally {db.endTransaction();}
    }
    synchronized JSONArray list() throws Exception {
        JSONArray rows=new JSONArray();try(Cursor c=getReadableDatabase().rawQuery("SELECT payload FROM runs ORDER BY started_at DESC",null)){while(c.moveToNext())rows.put(new JSONObject(c.getString(0)));}return rows;
    }
    synchronized String export(String format) throws Exception {
        JSONArray rows=list();if(format.equals("json"))return new JSONObject().put("schemaVersion",1).put("exportedAt",Instant.now().toString()).put("runs",rows).toString(2)+"\n";
        if(!format.equals("csv"))throw new IllegalArgumentException("不支持的导出格式");
        String[] keys={"startedAt","status","score","durationSeconds","sliced","bestCombo","maxStreak","perfects","missed","bombs","level"};
        StringBuilder csv=new StringBuilder("\ufeff开始时间,状态,得分,游戏秒数,切中水果,最高连斩,最高连续切中,完美西瓜斩,漏果,炸弹,最高难度\r\n");
        for(int i=0;i<rows.length();i++){JSONObject r=rows.getJSONObject(i);for(int k=0;k<keys.length;k++){if(k>0)csv.append(',');String value=r.optString(keys[k],"0");if(keys[k].equals("status"))value=label(value);csv.append('"').append(value.replace("\"","\"\"")).append('"');}csv.append("\r\n");}return csv.toString();
    }
    private String label(String s){switch(s){case "completed":return "已完成";case "abandoned":return "主动结束";case "closed":return "关闭窗口";case "interrupted":return "意外中断";default:return "进行中";}}
}
