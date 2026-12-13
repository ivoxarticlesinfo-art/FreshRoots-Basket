package com.aiya.mobile;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AiyaAndroidPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
