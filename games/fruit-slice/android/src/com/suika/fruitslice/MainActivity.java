package com.suika.fruitslice;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;

public final class MainActivity extends Activity {
    private static final String HOST="appassets.androidplatform.net";
    private static final String URL="https://"+HOST+"/assets/index.html";
    private static final int EXPORT_REQUEST=120;
    private WebView web;
    private RecordsStore records;
    private String recordsError;
    private String exportFormat,exportId;
    private boolean destroyed,exiting,qa,paused;

    @Override public void onCreate(Bundle savedState) {
        super.onCreate(savedState);qa=getIntent().getBooleanExtra("suika_qa",false);
        if(Build.VERSION.SDK_INT>=30)getWindow().setDecorFitsSystemWindows(false);
        else getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE|View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN|View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        try{records=new RecordsStore(this);records.recover();}catch(Exception error){recordsError=error.getMessage();}
        FrameLayout root=new FrameLayout(this);root.setBackgroundColor(Color.rgb(16,27,23));setContentView(root);
        root.setOnApplyWindowInsetsListener((view,insets)->{
            if(Build.VERSION.SDK_INT>=30){android.graphics.Insets safe=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());view.setPadding(safe.left,safe.top,safe.right,safe.bottom);}
            else view.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());
            return insets;
        });
        web=new WebView(this);web.setBackgroundColor(Color.rgb(16,27,23));root.addView(web,new FrameLayout.LayoutParams(-1,-1));
        WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);settings.setSupportZoom(false);settings.setDefaultTextEncodingName("UTF-8");settings.setMediaPlaybackRequiresUserGesture(true);
        WebView.setWebContentsDebuggingEnabled(qa);web.addJavascriptInterface(new RecordsBridge(),"AndroidRecords");
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){Uri u=request.getUrl();return !isLocal(u);}
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest request){
                Uri uri=request.getUrl();if(!isLocal(uri))return errorResponse(403,"Forbidden");
                String relative=uri.getPath().substring("/assets/".length());if(relative.isEmpty())relative="index.html";
                if(relative.contains("..")||relative.indexOf('\\')>=0||relative.indexOf('\0')>=0)return errorResponse(403,"Forbidden");
                try{InputStream data=getAssets().open("game/"+relative);HashMap<String,String> headers=new HashMap<>();headers.put("Cache-Control","no-store");return new WebResourceResponse(mime(relative),"UTF-8",200,"OK",headers,data);}catch(Exception error){return errorResponse(404,"Not Found");}
            }
            @Override public void onPageFinished(WebView view,String url){if(recordsError!=null)new AlertDialog.Builder(MainActivity.this).setTitle("记录暂时无法读取").setMessage("游戏仍可游玩，原记录文件会保留。\n"+recordsError).setPositiveButton("知道了",null).show();}
        });
        web.setWebChromeClient(new WebChromeClient(){@Override public boolean onConsoleMessage(ConsoleMessage message){if(qa)Log.println(message.messageLevel()==ConsoleMessage.MessageLevel.ERROR?Log.ERROR:Log.INFO,"SuikaJS",message.message());return true;}});
        if(Build.VERSION.SDK_INT>=33)getOnBackInvokedDispatcher().registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::handleBack);
        web.loadUrl(URL+(qa?"?qa=1":""));root.requestApplyInsets();
    }
    private boolean isLocal(Uri uri){return "https".equals(uri.getScheme())&&HOST.equals(uri.getHost())&&uri.getPath()!=null&&uri.getPath().startsWith("/assets/");}
    private String mime(String name){String ext=name.toLowerCase(Locale.ROOT);if(ext.endsWith(".html"))return "text/html";if(ext.endsWith(".js"))return "text/javascript";if(ext.endsWith(".css"))return "text/css";if(ext.endsWith(".svg"))return "image/svg+xml";if(ext.endsWith(".json"))return "application/json";if(ext.endsWith(".png"))return "image/png";return "text/plain";}
    private WebResourceResponse errorResponse(int status,String message){return new WebResourceResponse("text/plain","UTF-8",status,message,new HashMap<>(),new ByteArrayInputStream(message.getBytes(StandardCharsets.UTF_8)));}
    private String ok(Object data){try{return new JSONObject().put("ok",true).put("data",data).toString();}catch(Exception error){return fail(error);}}
    private String fail(Exception error){try{return new JSONObject().put("ok",false).put("error",error.getMessage()==null?"记录操作失败":error.getMessage()).toString();}catch(Exception ignored){return "{\"ok\":false,\"error\":\"记录操作失败\"}";}}
    private RecordsStore store() throws Exception{if(recordsError!=null||records==null)throw new IllegalStateException(recordsError==null?"存储不可用":recordsError);return records;}

    public final class RecordsBridge {
        @JavascriptInterface public String write(String record){try{return ok(store().write(record));}catch(Exception error){return fail(error);}}
        @JavascriptInterface public String list(){try{return ok(store().list());}catch(Exception error){return fail(error);}}
        @JavascriptInterface public void haptic(){runOnUiThread(()->{if(web!=null)web.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK);});}
        @JavascriptInterface public void exportRecords(String format,String id){runOnUiThread(()->{
            if(!id.matches("export-[0-9]{1,10}"))return;
            if(!format.equals("csv")&&!format.equals("json")){completeExport(id,"{\"ok\":false,\"error\":\"不支持的导出格式\"}");return;}
            if(exportId!=null){completeExport(id,"{\"ok\":false,\"error\":\"请先完成当前导出\"}");return;}
            exportFormat=format;exportId=id;
            try{Intent save=new Intent(Intent.ACTION_CREATE_DOCUMENT);save.addCategory(Intent.CATEGORY_OPENABLE);save.setType(format.equals("json")?"application/json":"text/csv");save.putExtra(Intent.EXTRA_TITLE,"西瓜切水果-游戏记录."+format);startActivityForResult(save,EXPORT_REQUEST);}catch(Exception error){completeExport(id,fail(error));exportId=null;}
        });}
    }
    private void completeExport(String id,String response){if(web!=null&&!destroyed)web.evaluateJavascript("window.__suikaExportComplete&&window.__suikaExportComplete("+JSONObject.quote(id)+","+response+")",null);}
    @Override protected void onActivityResult(int requestCode,int resultCode,Intent result){super.onActivityResult(requestCode,resultCode,result);if(requestCode!=EXPORT_REQUEST||exportId==null)return;String id=exportId;exportId=null;
        if(resultCode!=RESULT_OK||result==null||result.getData()==null){completeExport(id,"{\"ok\":true,\"canceled\":true}");return;}
        try(OutputStream stream=getContentResolver().openOutputStream(result.getData(),"wt")){if(stream==null)throw new IllegalStateException("无法打开保存位置");stream.write(store().export(exportFormat).getBytes(StandardCharsets.UTF_8));stream.flush();completeExport(id,"{\"ok\":true}");}catch(Exception error){completeExport(id,fail(error));}
    }
    @Override protected void onPause(){super.onPause();paused=true;if(web!=null&&!destroyed)web.evaluateJavascript("window.suikaLifecycle&&window.suikaLifecycle.pause()",ignored->{if(paused&&web!=null&&!destroyed)web.onPause();});}
    @Override protected void onResume(){super.onResume();paused=false;if(web!=null&&!destroyed)web.onResume();}
    @Override public void onBackPressed(){handleBack();}
    private void handleBack(){if(web==null||destroyed)return;web.evaluateJavascript("Boolean(window.suikaLifecycle&&window.suikaLifecycle.back())",handled->{if(!"true".equals(handled)&&!exiting)new AlertDialog.Builder(this).setTitle("退出游戏？").setMessage("当前记录会保存在这台手机上。").setNegativeButton("继续玩",null).setPositiveButton("退出",(d,w)->{exiting=true;web.evaluateJavascript("window.suikaLifecycle&&window.suikaLifecycle.close()",done->finish());}).show();});}
    @Override protected void onDestroy(){destroyed=true;if(web!=null){web.removeJavascriptInterface("AndroidRecords");web.destroy();web=null;}if(records!=null)records.close();super.onDestroy();}
}
